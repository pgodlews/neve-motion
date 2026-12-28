// Illustrative combinations, listed explicitly so the intermediate ratios matter.
export const gears = {
  "2×12 road": [[55, 40], [11,12,13,14,15,17,19,21,24,28,32,36]],
  "1×12 road": [[52], [10,11,12,13,15,17,19,21,24,28,32,36]],
  "1× classics": [[55], [10,11,12,13,14,15,16,17,19,21,24,28]],
  "1×13 wide": [[46], [10,11,12,13,15,17,19,21,24,28,32,38,46]],
  "1× time trial": [[64], [11,12,13,14,15,16,17,19,21,24,27,30]],
};
export const bikes = {
  "All-round": { bike: 8, drag: .039, depth: 45, yaw: .12 },
  "Climbing": { bike: 7.3, drag: .046, depth: 32, yaw: .08 },
  "Aero road": { bike: 8.3, drag: .031, depth: 58, yaw: .16 },
  "Time trial": { bike: 9.4, drag: .027, depth: 80, yaw: .22 },
};
export const roles = {
  Leader: [68, 178, 365, 21000, 1050],
  Domestique: [74, 185, 354, 20000, 1100],
  Climber: [59, 169, 337, 15500, 880],
  Sprinter: [78, 183, 341, 28500, 1570],
  "Lead-out": [76, 186, 361, 23800, 1350],
  Breakaway: [70, 179, 356, 22500, 1170],
};
export function profile(name, role = "Leader") {
  const [mass, height, cp, w, sprint] = roles[role];
  const [rings, cassette] = gears["2×12 road"];
  return { name, role, mass, height, cp, w, sprint, recovery: 300, fade: 3, heat: .45,
    low: 80, high: 100, penalty: 1.1, measured: 0,
    upright: .85, hoods: .71, drops: .61, tuck: .54, tt: .47,
    type: "All-round", ...bikes["All-round"], width: 28, crr: .004, crank: 172.5,
    rings, cassette, wheel: 2.105, efficiency: .98, chainLoss: .012, saveKg: .17, saveDrag: .0015 };
}
export const plan = { attack: 2, chase: .6, pull: 1, protect: 8, lead: 1, cooperate: 2 };
export function team(name, names, color) {
  return { name, color, objective: "Win", rivalMode:"Custom", plan: { ...plan, pull:Math.min(1,names.length-1) },
    riders: names.map((n, i) => profile(n, Object.keys(roles)[i % 6])) };
}

export function field() {
  const teams=[team("Névé Racing",["Leo Martin","Finn Clarke","Eli Navarro"],"#088769"),
    team("Velo Rosso",["Matteo Ricci","Remy Costa","Noah Garcia"],"#e36342"),
    team("Alpine Works",["Luca Weber","Tom Keller","Max Laurent"],"#5775df")];
  for (const t of teams) t.rivalMode="Random";
  teams[1].riders[2]=profile("Noah Garcia","Sprinter");
  teams[2].riders[1]=profile("Tom Keller","Breakaway");
  return teams;
}
