// Distances are kilometres remaining. Custom plans use the exact input numbers.
// Named plans scale their trigger distances to short courses.
export const playbook = ["Early break", "Cover attacks", "Sprint train", "Late attack", "High tempo"];
export const rivalModes = ["Custom", "Random", ...playbook];

export function planFor(team, name, km) {
  const { plan, riders } = team;
  const index = role => riders.findIndex(r=>r.role===role);
  const helper = index("Domestique")>=0 ? index("Domestique") : Math.min(1,riders.length-1);
  const lead = index("Lead-out")>=0 ? index("Lead-out") : helper;
  switch (name) {
    case "Custom": return { ...plan };
    case "Early break": return { attack:km*.8, chase:.25, cooperate:Math.min(8,km*.15), lead:0, protect:0, pull:helper };
    case "Cover attacks": return { attack:Math.min(3,km*.09), chase:1, cooperate:2, lead:0, protect:km, pull:helper };
    case "Sprint train": return { attack:.22, chase:.75, cooperate:1, lead:Math.min(1.6,km*.2), protect:km*.35, pull:lead };
    case "Late attack": return { attack:Math.min(4,km*.18), chase:.35, cooperate:0, lead:0, protect:km*.4, pull:helper };
    case "High tempo": return { attack:Math.min(9,km*.4), chase:.9, cooperate:3, lead:0, protect:km, pull:helper };
    default: throw Error("Unknown tactic "+name);
  }
}

// Independent draws keep a fixed opponent's plan and the form/weather stream
// unchanged when another opponent switches between named, random and custom.
export function resolveTeams(teams,focus,km,seed=0) {
  return teams.map((team,id)=>{
    let tactic = id===focus ? "Custom" : team.rivalMode??"Custom";
    if (tactic==="Random") {
      let x=(seed+Math.imul(id+1,0x85ebca6b))>>>0;
      x=Math.imul(x^(x>>>16),0x7feb352d);
      x=Math.imul(x^(x>>>15),0x846ca68b);
      tactic=playbook[((x^(x>>>16))>>>0)%playbook.length];
    }
    const plan=planFor(team,tactic,km);
    const objective=tactic==="Early break" ? "Breakaway" : team.objective;
    return { ...team, tactic, plan, objective };
  });
}
