// Planner assumptions, deliberately separate from the live ride and its trainer.
export const model = {
  // Extra wake strength ramps in between 30° and 50° apparent yaw.
  yawStart: 30, yawEnd: 50, yawGain: .22, maxSaving: .95, draftSeconds: .4,
  step: .2, clearance: .72, bikeLength: 1.78, maxTime: 18 * 3600, groupGap: 14, wetGrip: .72,
  physiology: {
    hot: 22, workUnit: 1e6, minCP: .6, minW: .45, reserveFade: 1.45,
    refillCost: .65, sprintExponent: .65,
  },
  area: .395, referenceMass: 70, referenceHeight: 180, depthDrag: .00009, widthDrag: .00045,
  chainLossSmall: .001, liveEfficiency: .975, minCadencePower: .48,
  sprintMetres: 220, turnSeconds: 24, attackSeconds: 32, variation: .028, windVariation: .12,
};
