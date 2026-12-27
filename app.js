const DC_ROWS = ["23456789", "QWRTYOP/", "SDFGHJKL", "ZXCVBNM:"];
const DC_ALPHA = DC_ROWS.join("");
const DC_XOR_KEY = [0x03, 0x10, 0x19, 0x99, 0x19, 0x11, 0x20, 0x02];

const SC_ROWS = ["02345678", "9BCDFGHJ", "KLMNPQRS", "TVWXYZ:/"];
const SC_ALPHA = SC_ROWS.join("");
const SC_XOR_KEY = [0x27, 0x08, 0x19, 0x69];

const ZONES = [
  "Green Grove",
  "Rusty Ruin",
  "Spring Stadium",
  "Diamond Dust",
  "Volcano Valley",
  "Gene Gadget",
  "Panic Puppet"
];

const $ = (id) => document.getElementById(id);

function clamp(value, min, max) {
  if (Number.isNaN(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function levelName(index) {
  if (index > 20) return "Final Fight";
  const zone = ZONES[Math.floor(index / 3)];
  const act = (index % 3) + 1;
  return `${zone} Act ${act}${index % 3 === 2 ? " (boss)" : ""}`;
}

function makeEmptyGroups() {
  return Array.from({ length: 7 }, () => [0, 0, 0]);
}

function makeFullGroups() {
  return Array.from({ length: 7 }, (_, i) => [i < 5 ? 1 : 0, i < 5 ? 1 : 0, 1]);
}

function createNewSave() {
  return {
    score: 0,
    level: 0,
    extra: 0,
    prog: 0,
    done: 0,
    groups: makeEmptyGroups()
  };
}

function createFullSave() {
  return {
    score: 50000,
    level: 21,
    extra: 1,
    prog: 22,
    done: 1,
    groups: makeFullGroups()
  };
}

function copySave(save) {
  return {
    score: save.score,
    level: save.level,
    extra: save.extra,
    prog: save.prog,
    done: save.done,
    groups: save.groups.map((g) => g.slice())
  };
}

function encodeDC(save) {
  const b = [0, 0, 0, 0, 0, 0, 0, 0];
  b[0] = (save.score >> 8) & 0xFF;
  b[1] = save.score & 0xFF;
  b[2] = (save.level + save.extra) & 0xFF;
  b[3] = (save.prog + (save.done ? 1 : 0)) & 0xFF;

  let medalBits = 0;
  let emeraldBits = 0;
  save.groups.forEach((g, i) => {
    if (g[0]) medalBits |= 1 << (13 - 2 * i);
    if (g[1]) medalBits |= 1 << (12 - 2 * i);
    if (g[2]) emeraldBits |= 1 << (7 - i);
  });

  b[4] = medalBits >> 8;
  b[5] = medalBits & 0xFF;
  b[6] = emeraldBits;

  let sum = 0;
  for (let i = 0; i < 7; i++) {
    sum = (sum + b[i]) & 0xFF;
  }

  b[2] |= (sum & 0x07) << 5;
  b[3] |= ((sum >> 3) & 0x07) << 5;
  b[4] |= sum & 0xC0;

  for (let i = 0; i < 8; i++) {
    b[i] ^= DC_XOR_KEY[i];
  }

  const bits = b.slice(0, 7)
    .map((x) => x.toString(2).padStart(8, "0"))
    .join("")
    .slice(0, 55);

  let out = "";
  for (let i = 0; i < 55; i += 5) {
    out += DC_ALPHA[parseInt(bits.slice(i, i + 5), 2)];
  }
  return out;
}

function decodeDC(input) {
  const str = input.toUpperCase().replace(/\s+/g, "").replace(/;/g, "/").replace(/0/g, "O");
  if (str.length !== 11) {
    return { err: `Needs exactly 11 characters (${str.length} entered).` };
  }

  let bits = "";
  for (const ch of str) {
    const idx = DC_ALPHA.indexOf(ch);
    if (idx < 0) {
      return { err: `"${ch}" is not on the game's keyboard.` };
    }
    bits += idx.toString(2).padStart(5, "0");
  }
  bits += "0";

  const b = [];
  for (let i = 0; i < 56; i += 8) {
    b.push(parseInt(bits.slice(i, i + 8), 2));
  }
  b.push(0);

  for (let i = 0; i < 8; i++) {
    b[i] ^= DC_XOR_KEY[i];
  }

  const storedSum = (b[2] >> 5) | ((b[3] >> 5) << 3) | (b[4] & 0xC0);
  b[2] &= 0x1F;
  b[3] &= 0x1F;
  b[4] &= 0x3F;

  let calcSum = 0;
  for (let i = 0; i < 7; i++) {
    calcSum = (calcSum + b[i]) & 0xFF;
  }

  if (calcSum !== storedSum) {
    return { err: "Checksum mismatch: the game would reject this code." };
  }
  if (b[2] > 0x17 || b[3] > 0x17) {
    return { err: "Level or progress value out of range: the game would reject this code." };
  }

  const medalWord = (b[4] << 8) | b[5];
  const groups = [0, 1, 2, 3, 4, 5, 6].map((i) => [
    i > 4 ? 0 : (medalWord >> (13 - 2 * i)) & 1,
    i > 4 ? 0 : (medalWord >> (12 - 2 * i)) & 1,
    (b[6] >> (7 - i)) & 1
  ]);
  const dropped = [5, 6].reduce(
    (acc, i) => acc + ((medalWord >> (13 - 2 * i)) & 1) + ((medalWord >> (12 - 2 * i)) & 1),
    0
  );

  return {
    st: {
      score: (b[0] << 8) | b[1],
      level: Math.min(b[2], 21),
      extra: b[2] > 21 ? b[2] - 21 : 0,
      prog: Math.min(b[3], 22),
      done: b[3] > 22 ? 1 : 0,
      groups
    },
    dropped
  };
}

function encodeSC(state) {
  const b = [
    (state.score >> 8) & 0xFF,
    state.score & 0xFF,
    ((state.cont * 10 + state.med) & 0x7F) | ((state.emer & 4) ? 0x80 : 0),
    ((state.lives & 0x0F) << 4) | ((state.emer & 3) << 2),
    0
  ];

  const sum = b[0] + b[1] + b[2] + b[3];
  b[3] |= sum >> 8;
  b[4] = sum & 0xFF;

  for (let i = 0; i < 4; i++) {
    b[i] ^= SC_XOR_KEY[i];
  }

  const bits = b.map((x) => x.toString(2).padStart(8, "0")).join("");
  let out = "";
  for (let i = 0; i < 40; i += 5) {
    out += SC_ALPHA[parseInt(bits.slice(i, i + 5), 2)];
  }
  return out;
}

function decodeSC(input) {
  const str = input.toUpperCase().replace(/\s+/g, "").replace(/;/g, "/").replace(/O/g, "0");
  if (str.length !== 8) {
    return { err: `Needs exactly 8 characters (${str.length} entered).` };
  }

  let bits = "";
  for (const ch of str) {
    const idx = SC_ALPHA.indexOf(ch);
    if (idx < 0) {
      return { err: `"${ch}" is not on the Sega Channel keyboard.` };
    }
    bits += idx.toString(2).padStart(5, "0");
  }

  const b = [];
  for (let i = 0; i < 40; i += 8) {
    b.push(parseInt(bits.slice(i, i + 8), 2));
  }

  for (let i = 0; i < 4; i++) {
    b[i] ^= SC_XOR_KEY[i];
  }

  const calcSum = b[0] + b[1] + b[2] + (b[3] & 0xFC);
  const storedSum = ((b[3] & 3) << 8) | b[4];
  if (calcSum !== storedSum) {
    return { err: "Checksum mismatch: Part Two would reject this code." };
  }

  const packed = b[2] & 0x7F;
  return {
    st: {
      score: (b[0] << 8) | b[1],
      cont: Math.floor(packed / 10),
      med: packed % 10,
      emer: ((b[3] >> 2) & 3) | ((b[2] & 0x80) ? 4 : 0),
      lives: b[3] >> 4
    }
  };
}

function completionParts(save) {
  const medals = save.groups.reduce((a, g) => a + g[0] + g[1], 0);
  const emeralds = save.groups.reduce((a, g) => a + 3 * g[2], 0);
  const scorePoints = save.done || save.score === 50000 ? 14 : Math.floor(save.score / 3572);

  return [
    ["medals", medals],
    ["emeralds", emeralds],
    ["Time Challenge", save.prog],
    ["campaign levels", save.level],
    ["Final Fight", save.level >= 21 ? 2 : 0],
    ["Final Fight beaten", save.level >= 21 && save.extra ? 10 : 0],
    ["Score Run", save.extra === 2 ? 3 : 0],
    ["score", scorePoints]
  ];
}

function completionPct(save) {
  return completionParts(save).reduce((sum, item) => sum + item[1], 0);
}

function getGameView(save) {
  const view = copySave(save);
  view.groups.forEach((g, z) => {
    if (z > 4) {
      g[0] = 0;
      g[1] = 0;
    }
  });

  const unlocked = !view.done && completionPct(view) >= 100;
  if (unlocked) {
    view.score = 0;
  }
  if (view.done || unlocked) {
    view.groups = makeFullGroups();
    view.level = 21;
    view.prog = 22;
    view.done = 1;
  }
  return view;
}

function legalizeSave(save) {
  const v = copySave(save);
  v.score = Math.min(v.score, 50000);
  v.level = Math.max(1, Math.min(v.level, 21));

  const maximize = () => {
    v.groups = makeFullGroups();
    v.level = 21;
    v.prog = 22;
    v.done = 1;
    v.extra = Math.max(1, v.extra);
    return v;
  };

  if (v.done) return maximize();

  v.groups = v.groups.map((g, z) => [
    z < 5 && 3 * z <= v.level ? g[0] : 0,
    z < 5 && 3 * z + 1 <= v.level ? g[1] : 0,
    3 * z <= v.level ? g[2] : 0
  ]);

  v.extra = v.level === 21 && v.groups.every((g) => g[2]) ? Math.min(v.extra, 1) : 0;
  v.prog = Math.min(v.prog, v.extra ? 22 : v.level);

  return completionPct(v) >= 100 ? maximize() : v;
}

function findProblems(save) {
  const issues = [];
  const L = save.level;
  const g = save.groups;

  if (L < 1) issues.push("no level cleared yet, so the game shows no password");
  if (save.score > 50000) issues.push("score above the 50000 cap");
  if (g.some((x, z) => z > 4 && (x[0] || x[1]))) issues.push("medals in zones 6-7");
  if (g.some((x, z) => z < 5 && ((x[0] && 3 * z > L) || (x[1] && 3 * z + 1 > L)))) {
    issues.push("medals from an act not reached");
  }
  if (g.some((x, z) => x[2] && 3 * z > L)) issues.push("an emerald from a zone not reached");
  if (save.prog > (L === 21 && save.extra ? 22 : L)) issues.push("Time Challenge ahead of the campaign");
  if (save.extra && !g.every((x) => x[2])) issues.push("Final Fight beaten without all 7 emeralds");
  if (save.extra === 2 && !save.done) issues.push("Score Run cleared before 100%");

  if (save.done) {
    const complete = save.extra && L === 21 && save.prog === 22 &&
      g.every((x, z) => x[2] && (z > 4 || (x[0] && x[1])));
    if (!complete) issues.push("100% flag without everything unlocked");
  } else if (completionPct(save) >= 100) {
    issues.push("100% without the completion flag");
  }

  return issues;
}

function randomDCState(randInt, isNormal) {
  const s = {
    score: randInt(isNormal ? 50001 : 65536),
    level: randInt(22),
    extra: randInt(3),
    prog: randInt(23),
    done: randInt(8) === 0 ? 1 : 0,
    groups: Array.from({ length: 7 }, () => [randInt(2), randInt(2), randInt(2)])
  };

  if (isNormal) {
    if (randInt(3) === 0) {
      s.level = 21;
      s.groups.forEach((g) => { g[2] = 1; });
    }
    s.prog = randInt(s.level + 1);
    return legalizeSave(s);
  }

  if (s.extra) s.level = 21;
  if (s.done) s.prog = 22;
  return s;
}

let mode = "dc";
let normalRules = true;
let dcState = createNewSave();
let scState = { score: 0, cont: 0, med: 0, emer: 0, lives: 3 };
let decodedPending = null;

const levelSelect = $("dcLevel");
for (let i = 0; i < 22; i++) {
  const opt = document.createElement("option");
  opt.value = i;
  opt.textContent = levelName(i);
  levelSelect.appendChild(opt);
}

const tbody = $("zoneTable").querySelector("tbody");
for (let z = 0; z < 7; z++) {
  const tr = document.createElement("tr");
  const flagCells = [0, 1, 2]
    .map((k) => `<td><input type="checkbox" data-g="${z}" data-k="${k}"${z > 4 && k < 2 ? " disabled" : ""}></td>`)
    .join("");
  const tcCells = [1, 2, 3]
    .map((a) => `<td><input type="checkbox" data-tc="${z * 3 + a}"></td>`)
    .join("");
  tr.innerHTML = `<td>${ZONES[z]}</td>${flagCells}${tcCells}`;
  tbody.appendChild(tr);
}

const finalRow = document.createElement("tr");
finalRow.innerHTML = '<td>Final Fight</td><td colspan="3"></td><td colspan="3"><input type="checkbox" data-tc="22"></td>';
tbody.appendChild(finalRow);

tbody.querySelectorAll("input[data-tc]").forEach((cb) => {
  cb.addEventListener("input", () => {
    const n = Number(cb.dataset.tc);
    $("dcProg").value = cb.checked ? n : n - 1;
    readFromUI();
  });
});

function renderKeyboard(alphabet, code) {
  const kb = $("keyboard");
  kb.innerHTML = "";
  for (const ch of alphabet) {
    const positions = [];
    for (let i = 0; i < code.length; i++) {
      if (code[i] === ch) positions.push(i + 1);
    }
    const keyEl = document.createElement("div");
    keyEl.textContent = ch;
    if (positions.length) {
      keyEl.className = "hit";
      const sub = document.createElement("sub");
      sub.textContent = positions.join(",");
      keyEl.appendChild(sub);
    }
    kb.appendChild(keyEl);
  }
}

function renderCode(code) {
  $("codeDisplay").innerHTML = [...code].map((ch) => `<span>${ch}</span>`).join("");
}

function syncDisabledControls() {
  const L = dcState.level;
  const allEmeralds = dcState.groups.every((g) => g[2]);
  const tcMax = L === 21 && dcState.extra ? 22 : L;
  const locked = normalRules && Boolean(dcState.done);

  tbody.querySelectorAll("input[data-g]").forEach((cb) => {
    const z = Number(cb.dataset.g);
    const k = Number(cb.dataset.k);
    cb.disabled = normalRules && (locked || (k < 2 ? z > 4 || 3 * z + k > L : 3 * z > L));
  });

  tbody.querySelectorAll("input[data-tc]").forEach((cb) => {
    cb.disabled = normalRules && (locked || Number(cb.dataset.tc) > tcMax);
  });

  levelSelect.options[0].disabled = normalRules;
  $("dcExtra").disabled = normalRules && !(L === 21 && allEmeralds);
  $("dcExtra").options[0].disabled = normalRules && Boolean(dcState.done);
  $("dcExtra").options[2].disabled = normalRules && !dcState.done;

  const maxScore = normalRules ? 50000 : 65535;
  $("dcScore").max = maxScore;
  $("dcProg").max = normalRules ? tcMax : 22;
  document.querySelector('label[for="dcScore"]').textContent = `Saved score (0-${maxScore}, shown ×10)`;
}

function renderWarnings(state, view) {
  const lines = [];
  const issues = findProblems(state);
  if (issues.length) {
    lines.push(`Not possible in normal play: ${issues.join("; ")}.`);
  }
  const normalizedCode = encodeDC(view);
  if (normalizedCode !== encodeDC(state)) {
    lines.push(`The game will change this on load and then show it as ${normalizedCode}.`);
  }
  $("warnMsg").textContent = lines.join(" ");
}

function renderDC() {
  const code = encodeDC(dcState);
  renderCode(code);
  renderKeyboard(DC_ALPHA, code);
  $("copyMsg").textContent = "";

  const view = getGameView(dcState);
  const breakdown = completionParts(view)
    .filter((item) => item[1])
    .map((item) => `${item[0]} ${item[1]}`)
    .join(", ");
  $("pctMsg").textContent = `Completion the game should show: ${completionPct(view)}% (${breakdown})`;
  renderWarnings(dcState, view);
}

function renderSC() {
  const code = encodeSC(scState);
  renderCode(code);
  renderKeyboard(SC_ALPHA, code);
  $("warnMsg").textContent = scState.cont > 9 || scState.lives > 9
    ? "Not possible in normal play: more than 9 continues or lives."
    : "";
  $("copyMsg").textContent = "";
  $("pctMsg").textContent =
    `Part Two will start with ${scState.lives} lives, ${scState.cont} continues, ` +
    `${scState.emer} emeralds and a saved score of ${scState.score}.`;
}

function writeDCToUI() {
  $("dcScore").value = dcState.score;
  $("dcLevel").value = dcState.level;
  $("dcProg").value = dcState.prog;
  $("dcExtra").value = dcState.extra;
  $("dcDone").checked = Boolean(dcState.done);

  syncDisabledControls();

  tbody.querySelectorAll("input[data-g]").forEach((cb) => {
    cb.checked = Boolean(dcState.groups[cb.dataset.g][cb.dataset.k]);
  });
  tbody.querySelectorAll("input[data-tc]").forEach((cb) => {
    cb.checked = Number(cb.dataset.tc) <= dcState.prog;
  });

  renderDC();
}

function writeSCToUI() {
  $("scScore").value = scState.score;
  $("scLives").value = scState.lives;
  $("scCont").value = scState.cont;
  $("scMed").value = scState.med;
  $("scEm").value = scState.emer;
  renderSC();
}

function readFromUI() {
  if (mode === "sc") {
    scState.score = clamp(Number($("scScore").value), 0, 65535);
    scState.lives = clamp(Number($("scLives").value), 0, normalRules ? 9 : 15);
    scState.cont = clamp(Number($("scCont").value), 0, normalRules ? 9 : 12);
    scState.med = clamp(Number($("scMed").value), 0, 9);
    scState.emer = clamp(Number($("scEm").value), 0, 7);
    if (scState.cont * 10 + scState.med > 127) {
      scState.med = 7;
    }
    renderSC();
    return;
  }

  const wasDone = dcState.done;
  dcState.score = clamp(Number($("dcScore").value), 0, 65535);
  dcState.level = clamp(Number($("dcLevel").value), 0, 21);
  dcState.done = $("dcDone").checked ? 1 : 0;
  dcState.prog = clamp(Number($("dcProg").value), 0, 22);
  dcState.extra = clamp(Number($("dcExtra").value), 0, 2);

  tbody.querySelectorAll("input[data-g]").forEach((cb) => {
    dcState.groups[cb.dataset.g][cb.dataset.k] = cb.checked ? 1 : 0;
  });

  if (normalRules) {
    if (wasDone && !dcState.done) dcState.extra = 0;
    dcState = legalizeSave(dcState);
  } else {
    if (dcState.extra) dcState.level = 21;
    if (dcState.done) dcState.prog = 22;
  }

  writeDCToUI();
}

function setRules(isNormal) {
  normalRules = isNormal;
  $("rulesNormal").classList.toggle("active", isNormal);
  $("rulesUnhinged").classList.toggle("active", !isNormal);
  $("rulesNote").textContent = isNormal
    ? "Normal play: only saves a real playthrough could produce. Greyed boxes need more progress first."
    : "Unhinged: anything the password format can hold. The game may change or ignore parts.";
  $("presetNew").textContent = isNormal ? "Earliest save" : "Blank save";

  $("scCont").max = isNormal ? 9 : 12;
  $("scLives").max = isNormal ? 9 : 15;
  document.querySelector('label[for="scCont"]').textContent = `Continues (0-${isNormal ? 9 : 12})`;
  document.querySelector('label[for="scLives"]').textContent = `Lives (0-${isNormal ? 9 : 15})`;

  if (isNormal) {
    dcState = legalizeSave(dcState);
    scState.cont = Math.min(scState.cont, 9);
    scState.lives = Math.min(scState.lives, 9);
  }

  if (mode === "sc") writeSCToUI();
  else writeDCToUI();
}

function setMode(nextMode) {
  mode = nextMode;
  const isSC = nextMode === "sc";

  $("modeDC").classList.toggle("active", !isSC);
  $("modeSC").classList.toggle("active", isSC);
  $("dcCard").classList.toggle("hidden", isSC);
  $("scCard").classList.toggle("hidden", !isSC);

  $("subtitle").textContent = isSC
    ? "For the Sega Channel demo: the code Part One shows and Part Two asks for."
    : 'For the Director\'s Cut ROM\'s "Please enter your save game password" screen.';

  document.querySelector('label[for="decodeInput"]').textContent = isSC
    ? "Password (8 characters)"
    : "Password (11 characters)";

  $("decodeInput").value = "";
  $("decodeMsg").textContent = "";
  $("decodeOut").innerHTML = "";
  $("loadBtn").classList.add("hidden");
  decodedPending = null;

  if (isSC) writeSCToUI();
  else writeDCToUI();
}

function showTab(showGenerate) {
  $("panelGenerate").classList.toggle("hidden", !showGenerate);
  $("panelDecode").classList.toggle("hidden", showGenerate);
  $("tabGenerate").classList.toggle("active", showGenerate);
  $("tabDecode").classList.toggle("active", !showGenerate);
}

document.querySelectorAll("#panelGenerate input, #panelGenerate select").forEach((el) => {
  el.addEventListener("input", readFromUI);
});

$("presetNew").addEventListener("click", () => {
  dcState = createNewSave();
  if (normalRules) dcState.level = 1;
  writeDCToUI();
});

$("presetAll").addEventListener("click", () => {
  dcState = createFullSave();
  dcState.extra = 2;
  if (!normalRules) {
    dcState.score = 65535;
    dcState.groups = Array.from({ length: 7 }, () => [1, 1, 1]);
  }
  writeDCToUI();
});

$("randomBtn").addEventListener("click", () => {
  const randInt = (max) => Math.floor(Math.random() * max);
  if (mode === "sc") {
    scState = {
      score: randInt(65536),
      cont: randInt(normalRules ? 10 : 13),
      med: randInt(10),
      emer: randInt(8),
      lives: randInt(normalRules ? 10 : 16)
    };
    if (scState.cont * 10 + scState.med > 127) scState.med = 7;
    writeSCToUI();
    return;
  }
  dcState = randomDCState(randInt, normalRules);
  writeDCToUI();
});

$("copyBtn").addEventListener("click", async () => {
  const code = mode === "sc" ? encodeSC(scState) : encodeDC(dcState);
  try {
    await navigator.clipboard.writeText(code);
    $("copyMsg").textContent = `Copied ${code}`;
  } catch {
    $("copyMsg").textContent = `Copy isn't available here. Code: ${code}`;
  }
});

$("decodeInput").addEventListener("input", () => {
  const raw = $("decodeInput").value;
  const msg = $("decodeMsg");
  const out = $("decodeOut");

  out.innerHTML = "";
  $("loadBtn").classList.add("hidden");
  decodedPending = null;

  if (!raw.trim()) {
    msg.textContent = "";
    return;
  }

  const result = mode === "sc" ? decodeSC(raw) : decodeDC(raw);
  if (result.err) {
    msg.className = "msg bad";
    msg.textContent = result.err;
    return;
  }

  decodedPending = result.st;
  msg.className = "msg ok";
  msg.textContent = "Valid password.";

  if (mode === "sc") {
    const impossible = decodedPending.cont > 9 || decodedPending.lives > 9;
    const rows = [
      ["Score", `${decodedPending.score} (shown as ${decodedPending.score * 10})`],
      ["Lives", decodedPending.lives],
      ["Continues", decodedPending.cont],
      ["Medals", decodedPending.med],
      ["Emeralds", decodedPending.emer],
      [
        "Possible in normal play",
        impossible
          ? "No: the game never makes more than 9 continues or lives, though Part Two accepts it"
          : "Yes"
      ]
    ];
    out.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
    $("loadBtn").classList.remove("hidden");
    return;
  }

  const g = decodedPending.groups;
  const medalSummary = g
    .map((x, i) => (x[0] || x[1] ? `Z${i + 1}:${x[0] ? "1" : "-"}${x[1] ? "2" : "-"}` : ""))
    .filter(Boolean)
    .join(" ") || "none";

  const rows = [
    ["Score", decodedPending.score],
    ["Next campaign level", levelName(decodedPending.level)],
    ["Finish status", ["Not finished", "Beat the Final Fight", "Score Run cleared"][decodedPending.extra]],
    ["Time Challenge up to", decodedPending.prog ? levelName(decodedPending.prog - 1) : "none"],
    ["Completion", `${completionPct(getGameView(decodedPending))}%`],
    ["Completion flag", decodedPending.done ? "on" : "off"],
    ["Emeralds", `${g.filter((x) => x[2]).length} of 7`],
    ["Medals", medalSummary]
  ];

  if (result.dropped) {
    rows.push([
      "Note",
      `The game clears ${result.dropped} medal bit(s) in zones 6-7 when loading this code, ` +
      `so it shows this save as ${encodeDC(decodedPending)}`
    ]);
  }

  const issues = findProblems(decodedPending);
  if (result.dropped) issues.unshift("medals in zones 6-7");
  rows.push(["Possible in normal play", issues.length ? `No: ${issues.join("; ")}` : "Yes"]);

  out.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
  $("loadBtn").classList.remove("hidden");
});

$("loadBtn").addEventListener("click", () => {
  if (!decodedPending) return;
  const loaded = decodedPending;
  const needsUnhinged = mode === "sc"
    ? loaded.cont > 9 || loaded.lives > 9
    : findProblems(loaded).length > 0;

  if (normalRules && needsUnhinged) {
    setRules(false);
  }

  if (mode === "sc") {
    scState = { ...loaded };
    writeSCToUI();
  } else {
    dcState = copySave(loaded);
    writeDCToUI();
  }
  showTab(true);
});

$("tabGenerate").addEventListener("click", () => showTab(true));
$("tabDecode").addEventListener("click", () => showTab(false));
$("modeDC").addEventListener("click", () => setMode("dc"));
$("modeSC").addEventListener("click", () => setMode("sc"));
$("rulesNormal").addEventListener("click", () => setRules(true));
$("rulesUnhinged").addEventListener("click", () => setRules(false));

setRules(true);
setMode("dc");
