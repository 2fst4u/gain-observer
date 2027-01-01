import type {
  SimulationInput,
  GroundParams,
  Wire,
  TransmissionLine,
  SegmentLoad,
  NetworkLoad,
  AntennaType,
} from '../physics/types';
import {
  SWEEP_F_MIN_MHZ,
  SWEEP_F_MAX_MHZ,
  TRANSFORMER_CHOKE_OHMS,
  ATU_COMPONENT_Q,
  findFeedlinePreset,
  feedlineLossDb,
  FEED_BRIDGE_LENGTH_M,
  wavelengthMeters,
  FOLDED_DIPOLE_DEFAULT_APERTURE_M,
  FOLDED_DIPOLE_FEED_R_OHMS,
  halfWaveLength,
  referenceLength,
  SLOPING_V_MIN_TIP_Z_M,
} from '../physics/constants';
import type { AtuMatchConfig } from '../physics/impedance';
import {
  MAIN_WIRE_TAG,
  LEFT_LEG_TAG,
  RIGHT_LEG_TAG,
  FEED_BRIDGE_TAG,
  FEEDLINE_SHIELD_TAG,
  SLOPING_V_LEFT_STUB_TAG,
  SLOPING_V_RIGHT_STUB_TAG,
  TERMINATED_DELTA_LEFT_BASE_TAG,
  TERMINATED_DELTA_RIGHT_BASE_TAG,
  TERMINATED_DELTA_BRIDGE_TAG,
  VERTICAL_WHIP_TAG,
  INVERTED_L_VERTICAL_TAG,
  FOLDED_DIPOLE_OPPOSITE_TAG,
  FOLDED_DIPOLE_TERM_BRIDGE_TAG,
} from '../physics/tags';
import {
  buildInvertedVWires,
  buildSlopingVWires,
  buildDeltaLoopWires,
  buildTerminatedDeltaWires,
  buildVerticalWhipWires,
  buildInvertedLWires,
  buildFoldedAntennaWires,
  buildDipoleWires,
  buildYagiWires,
  deltaLoopBaseZ,
  buildFeedlineShieldWires,
} from './antennaGeometry';
import type { AntennaState } from './antennaStore';

export const FEEDLINE_SUPPORTED_TYPES = new Set<string>([
  'dipole',
  'inverted-v',
  'delta-loop',
  'sloping-v',
  'terminated-delta',
  'folded-dipole',
  'yagi',
]);

export const SLOPING_V_DEFAULT_TERMINATION_OHMS = 300;
export const TERMINATED_DELTA_DEFAULT_TERMINATION_OHMS = 600;

const RECOMMENDED_TERMINATING_RESISTORS: Record<AntennaType, number> = {
  'sloping-v': SLOPING_V_DEFAULT_TERMINATION_OHMS,
  'terminated-delta': TERMINATED_DELTA_DEFAULT_TERMINATION_OHMS,
  'folded-dipole': FOLDED_DIPOLE_FEED_R_OHMS,
  'dipole': 0,
  'inverted-v': 0,
  'delta-loop': 0,
  'vertical-whip': 0,
  'inverted-l': 0,
  'yagi': 0,
};

export function recommendedTerminatingResistor(antennaType: AntennaType): number {
  return RECOMMENDED_TERMINATING_RESISTORS[antennaType] ?? 0;
}

const SWR_VIEW_MIN_SPAN_MHZ = 0.05;
const DEFAULT_SWR_VIEW_SPAN_FRACTION = 0.2;

export function clampSwrView(centerMHz: number, spanMHz: number): { center: number; span: number } {
  const fullSpan = SWEEP_F_MAX_MHZ - SWEEP_F_MIN_MHZ;
  const span = Math.min(fullSpan, Math.max(SWR_VIEW_MIN_SPAN_MHZ, spanMHz));
  const half = span / 2;
  const center = Math.min(SWEEP_F_MAX_MHZ - half, Math.max(SWEEP_F_MIN_MHZ + half, centerMHz));
  return { center, span };
}

export function defaultSwrSpan(frequencyMHz: number): number {
  return clampSwrView(frequencyMHz, frequencyMHz * DEFAULT_SWR_VIEW_SPAN_FRACTION).span;
}

export function selectSwrWindow(
  state: Pick<AntennaState, 'swrViewCenterMHz' | 'swrViewSpanMHz'>,
): { startMHz: number; endMHz: number } {
  const { center, span } = clampSwrView(state.swrViewCenterMHz, state.swrViewSpanMHz);
  return { startMHz: center - span / 2, endMHz: center + span / 2 };
}

export function computeOptimalVAngleDeg(
  totalLengthM: number,
  frequencyMHz: number,
  heightM?: number,
): number {
  const lambda = 299.792458 / frequencyMHz;
  const legLen = Math.max(0.01, (totalLengthM - FEED_BRIDGE_LENGTH_M) / 2);
  let cosHalfV = 1 - (0.371 * lambda) / legLen;

  if (heightM !== undefined && heightM > SLOPING_V_MIN_TIP_Z_M) {
    const sinSlope = Math.min(1, Math.max(0, (heightM - SLOPING_V_MIN_TIP_Z_M) / legLen));
    const cosSlope = Math.sqrt(1 - sinSlope * sinSlope);
    if (cosSlope > 1e-6) {
      cosHalfV = cosHalfV / cosSlope;
    }
  }

  const halfVRad = Math.acos(Math.max(-1, Math.min(1, cosHalfV)));
  return Math.max(10, Math.min(180, (2 * halfVRad * 180) / Math.PI));
}

export function legMultipleFromLength(totalLengthM: number, frequencyMHz: number): number {
  const lambda = 299.792458 / frequencyMHz;
  const legLen = Math.max(0, (totalLengthM - FEED_BRIDGE_LENGTH_M) / 2);
  return Math.max(1, Math.round(legLen / lambda));
}

export function calculateDefaultLength(type: AntennaType, frequencyMHz: number): number {
  const lambda = 299.792458 / frequencyMHz;
  switch (type) {
    case 'dipole':
      return halfWaveLength(frequencyMHz);
    case 'inverted-v':
      return lambda * 0.5 * 0.97;
    case 'delta-loop':
      return lambda;
    case 'sloping-v':
      return lambda * 2;
    case 'terminated-delta':
      return lambda;
    case 'vertical-whip':
      return lambda * 0.25 * 0.95;
    case 'inverted-l':
      return lambda * 0.25 * 0.95;
    case 'folded-dipole':
      return halfWaveLength(frequencyMHz);
    case 'yagi':
      return referenceLength('yagi', frequencyMHz);
    default:
      return halfWaveLength(frequencyMHz);
  }
}

const FEEDLINE_SHIELD_SEGMENTS = 11;
const FEEDLINE_GROUND_GAP_M = 0.1;
// A fixed physical lift covers the whole supported sweep without moving wires
// when the operating frequency changes (Sommerfeld-Norton limit: 0.001 lambda).
export const MIN_REAL_GROUND_HEIGHT_M = wavelengthMeters(SWEEP_F_MIN_MHZ) * 0.001;

export function buildWires(
  state: Pick<AntennaState, 'antennaType' | 'length' | 'height' | 'orientation' | 'wireRadius' | 'segments' | 'frequency' | 'vAngle'> &
    Partial<Pick<AntennaState, 'feedlineId' | 'feedlineLength' | 'feedlineOffset' | 'whipCounterpoise' | 'foldedDipoleAperture' | 'yagiReflectorRatio' | 'yagiDirectorRatio' | 'deltaFeed' | 'terminatingResistor' | 'designFrequency' | 'groundId'>>,
): Wire[] {
  const wires = buildWiresInternal(state);
  const layout = computeFeedlineLayout(state);
  if (layout?.shield && state.antennaType !== 'delta-loop' && state.antennaType !== 'terminated-delta') {
    let bridge: Wire | undefined;
    for (let i = 0; i < wires.length; i++) {
      if (wires[i].tag === FEED_BRIDGE_TAG) {
        bridge = wires[i];
        break;
      }
    }
    if (bridge) {
      wires.push(...buildFeedlineShieldWires([...bridge.end],
        [bridge.end[0] - bridge.start[0], bridge.end[1] - bridge.start[1]],
        { ...layout.shield, lengthM: state.feedlineLength, frequencyMHz: state.frequency,
          segments: FEEDLINE_SHIELD_SEGMENTS }));
    }
  }
  return wires;
}

/** Complete physical geometry, including terminating bridges, ground wires and radials. */
export function buildPhysicalWires(state: Parameters<typeof buildWires>[0]): Wire[] {
  const wires = buildWires(state);
  const termination = buildTerminationElements({ ...state, terminatingResistor: state.terminatingResistor ?? 0 }, wires);
  return [...wires, ...termination.extraWires];
}

function computeFeedlineShield(
  state: Parameters<typeof computeFeedlineLayout>[0],
) {
  const layout = computeFeedlineLayout(state);
  return layout?.shield
    ? { ...layout.shield, segments: FEEDLINE_SHIELD_SEGMENTS, lengthM: state.feedlineLength,
        frequencyMHz: 'frequency' in state && typeof state.frequency === 'number' ? state.frequency : undefined }
    : null;
}

function buildWiresInternal(
  state: Pick<AntennaState, 'antennaType' | 'length' | 'height' | 'orientation' | 'wireRadius' | 'segments' | 'frequency' | 'vAngle'> &
    Partial<Pick<AntennaState, 'feedlineId' | 'feedlineLength' | 'feedlineOffset' | 'whipCounterpoise' | 'foldedDipoleAperture' | 'yagiReflectorRatio' | 'yagiDirectorRatio' | 'deltaFeed' | 'terminatingResistor' | 'designFrequency' | 'groundId'>>,
): Wire[] {
  const h = state.height;
  const minimumHeight = state.groundId && state.groundId !== 'free' && state.groundId !== 'perfect'
    ? MIN_REAL_GROUND_HEIGHT_M : 0;

  switch (state.antennaType) {
    case 'inverted-v':
      return buildInvertedVWires({
        length: state.length,
        height: h,
        orientation: state.orientation,
        wireRadius: state.wireRadius,
        segments: state.segments,
        frequency: state.frequency,
        vAngle: state.vAngle,
      });

    case 'sloping-v':
      return buildSlopingVWires(state);

    case 'delta-loop':
      return buildDeltaLoopWires({
        length: state.length,
        height: h,
        orientation: state.orientation,
        wireRadius: state.wireRadius,
        segments: state.segments,
        frequency: state.frequency,
        feedlineShield: computeFeedlineShield(state),
        feed: state.deltaFeed,
      });

    case 'terminated-delta':
      return buildTerminatedDeltaWires({
        length: state.length,
        height: h,
        orientation: state.orientation,
        wireRadius: state.wireRadius,
        segments: state.segments,
        frequency: state.frequency,
        feedlineShield: computeFeedlineShield(state),
      });

    case 'vertical-whip':
      return buildVerticalWhipWires({
        length: state.length,
        height: h,
        wireRadius: state.wireRadius,
        segments: state.segments,
        frequency: state.frequency,
        counterpoise: state.whipCounterpoise ?? false,
        designFrequency: state.designFrequency,
        minimumHeight,
      });

    case 'inverted-l':
      return buildInvertedLWires({
        length: state.length,
        height: h,
        orientation: state.orientation,
        wireRadius: state.wireRadius,
        segments: state.segments,
        frequency: state.frequency,
        counterpoise: state.whipCounterpoise ?? false,
        designFrequency: state.designFrequency,
        minimumHeight,
      });

    case 'folded-dipole':
      return buildFoldedAntennaWires({
        length: state.length,
        height: h,
        aperture: state.foldedDipoleAperture ?? FOLDED_DIPOLE_DEFAULT_APERTURE_M,
        orientation: state.orientation,
        wireRadius: state.wireRadius,
        segments: state.segments,
        frequency: state.frequency,
        terminatingResistor: state.terminatingResistor ?? 0,
      });

    case 'yagi':
      return buildYagiWires({
        length: state.length,
        height: h,
        orientation: state.orientation,
        wireRadius: state.wireRadius,
        segments: state.segments,
        layout: computeFeedlineLayout(state),
        reflectorRatio: state.yagiReflectorRatio,
        directorRatio: state.yagiDirectorRatio,
      });

    case 'dipole':
    default:
      return buildDipoleWires({
        length: state.length,
        height: h,
        orientation: state.orientation,
        wireRadius: state.wireRadius,
        segments: state.segments,
        layout: computeFeedlineLayout(state),
      });
  }
}

interface FeedlineLayout {
  readonly offset: number;
  readonly shield: { readonly bottomZ: number; readonly radius: number } | null;
}

function computeFeedlineLayout(
  state: Pick<AntennaState, 'length' | 'height'> &
    Partial<Pick<AntennaState, 'antennaType' | 'feedlineId' | 'feedlineLength' | 'feedlineOffset' | 'groundId' | 'deltaFeed'>>,
): FeedlineLayout | null {
  if (!FEEDLINE_SUPPORTED_TYPES.has(state.antennaType ?? '')) return null;

  const id = state.feedlineId;
  if (!id || id === 'none') return null;
  const preset = findFeedlinePreset(id);
  if (preset.id === 'none' || preset.shieldOuterRadiusM <= 0) return null;

  const len = state.feedlineLength;
  if (typeof len !== 'number' || !Number.isFinite(len) || len <= 0) return null;

  const limit = state.antennaType === 'dipole'
    ? Math.max(0, state.length / 2 - FEED_BRIDGE_LENGTH_M)
    : 0;
  const rawOffset = state.antennaType === 'dipole' ? (state.feedlineOffset ?? 0) : 0;
  const offset = Math.max(-limit, Math.min(limit, rawOffset));

  // A corner-fed delta loop's coax leaves from the base, not the apex.
  const topZ = state.antennaType === 'delta-loop' && state.deltaFeed === 'corner'
    ? deltaLoopBaseZ(state.length, state.height)
    : state.height;
  const realGround = state.groundId && state.groundId !== 'free' && state.groundId !== 'perfect';
  const minBottomZ = state.height > 0 && state.groundId !== 'free'
    ? (realGround ? MIN_REAL_GROUND_HEIGHT_M : FEEDLINE_GROUND_GAP_M) : -len;
  const desiredBottomZ = topZ - len;
  const bottomZ = Math.max(minBottomZ, desiredBottomZ);
  const drop = topZ - bottomZ;
  if (drop < 0.05) {
    return { offset, shield: null };
  }

  return {
    offset,
    shield: {
      bottomZ,
      radius: preset.shieldOuterRadiusM,
    },
  };
}

/**
 * Whether the generated model actually contains a differential feedline.
 * Selecting a cable preset alone is insufficient: zero/very short runs and
 * ground-clipped runs without a usable shield segment are direct feeds, so an
 * enabled impedance transformer must be applied in the display layer instead.
 */
export function isFeedlineActive(state: Parameters<typeof computeFeedlineLayout>[0]): boolean {
  return computeFeedlineLayout(state)?.shield != null;
}

function buildGroundParams(state: AntennaState): GroundParams {
  if (state.height <= 0 && state.antennaType !== 'vertical-whip' && state.antennaType !== 'inverted-l') return { type: 'free' };
  switch (state.groundId) {
    case 'free': return { type: 'free' };
    case 'perfect': return { type: 'perfect' };
    default:
      return { type: 'real', sigma: state.groundSigma, epsilon: state.groundEpsilon };
  }
}

function buildExcitation(
  state: AntennaState,
  wires: Wire[],
  feedlineActive: boolean,
  hasBridge: boolean,
  hasShield: boolean,
) {
  if (feedlineActive && hasShield) {
    return { wireTag: FEEDLINE_SHIELD_TAG, segment: wires.reduce((sum, wire) =>
      sum + (wire.tag === FEEDLINE_SHIELD_TAG ? wire.segments : 0), 0) };
  } else if (hasBridge) {
    return { wireTag: FEED_BRIDGE_TAG, segment: 1 };
  } else if (state.antennaType === 'delta-loop' || state.antennaType === 'terminated-delta') {
    let leftLeg: Wire | undefined;
    for (let i = 0; i < wires.length; i++) {
      if (wires[i].tag === LEFT_LEG_TAG) {
        leftLeg = wires[i];
        break;
      }
    }
    // Lower-corner feed: the left leg starts at the corner, so its first segment.
    if (state.antennaType === 'delta-loop' && state.deltaFeed === 'corner') return { wireTag: LEFT_LEG_TAG, segment: 1 };
    return { wireTag: LEFT_LEG_TAG, segment: leftLeg!.segments };
  } else if (state.antennaType === 'vertical-whip') {
    return { wireTag: VERTICAL_WHIP_TAG, segment: 1 };
  } else if (state.antennaType === 'inverted-l') {
    return { wireTag: INVERTED_L_VERTICAL_TAG, segment: 1 };
  } else {
    const mainWireCentreSeg = Math.ceil(state.segments / 2);
    return { wireTag: MAIN_WIRE_TAG, segment: mainWireCentreSeg };
  }
}

function buildFeedlineElements(state: AntennaState, feedlineActive: boolean, hasShield: boolean, sourceSegment: number) {
  const transmissionLines: TransmissionLine[] = [];
  const loads: SegmentLoad[] = [];
  const networks: NetworkLoad[] = [];

  if (feedlineActive && hasShield) {
    const preset = findFeedlinePreset(state.feedlineId);
    const electricalLength = state.feedlineLength / Math.max(0.05, preset.velocityFactor);
    const xfmrRatio = Math.max(1, state.transformerRatio);
    const xfmrActive = state.transformerEnabled && xfmrRatio > 1;

    // Cascade the ideal transformer into the distributed line's two-port.
    // A separate intermediate differential port on shield segment 1 would put
    // its common-mode choke in the differential circuit as well.
    transmissionLines.push({
      fromTag: FEED_BRIDGE_TAG,
      fromSegment: 1,
      toTag: FEEDLINE_SHIELD_TAG,
      toSegment: sourceSegment,
      z0: preset.z0,
      lengthM: electricalLength,
      impedanceRatio: xfmrActive ? xfmrRatio : undefined,
      lossModel: {
        physicalLengthM: state.feedlineLength,
        lossK1: preset.lossK1,
        lossK2: preset.lossK2,
      },
    });

    if (state.transformerEnabled) {
      loads.push({
        type: 4,
        wireTag: FEEDLINE_SHIELD_TAG,
        segmentStart: 1,
        segmentEnd: 1,
        param1: TRANSFORMER_CHOKE_OHMS,
        param2: 0,
        role: 'choke',
      });
    }
  }

  return { transmissionLines, loads, networks };
}

function findSlopingVLegTips(wires: Wire[]): {
  leftTip: Wire['start'];
  rightTip: Wire['end'];
} {
  let firstLeft: Wire | undefined;
  let lastRight: Wire | undefined;
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i]!;
    if (w.tag === LEFT_LEG_TAG && !firstLeft) firstLeft = w;
    if (w.tag === RIGHT_LEG_TAG) lastRight = w;
  }
  return {
    leftTip: firstLeft!.start,
    rightTip: lastRight!.end,
  };
}

/**
 * A ground wire from each leg tip down to the earth, with the terminating
 * resistor in it. The wire ends at z = 0, which the solver treats as bonded to
 * the soil: a good earth stake, with no resistance of its own.
 */
function buildSlopingVTermination(R: number, radius: number, wires: Wire[]) {
  const { leftTip, rightTip } = findSlopingVLegTips(wires);
  const extraWires: Wire[] = [];
  const loads: SegmentLoad[] = [];
  for (const [tip, tag] of [[leftTip, SLOPING_V_LEFT_STUB_TAG], [rightTip, SLOPING_V_RIGHT_STUB_TAG]] as const) {
    extraWires.push({ start: tip, end: [tip[0], tip[1], 0], radius, segments: 1, tag });
    loads.push({ type: 4, wireTag: tag, segmentStart: 1, segmentEnd: 1, param1: R, param2: 0 });
  }
  return { extraWires, loads };
}

function buildTerminatedDeltaTermination(R: number, radius: number, wires: Wire[]) {
  const extraWires: Wire[] = [];
  const loads: SegmentLoad[] = [];

  let leftHalfBase: Wire | undefined;
  let rightHalfBase: Wire | undefined;
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    if (w.tag === TERMINATED_DELTA_LEFT_BASE_TAG) leftHalfBase = w;
    else if (w.tag === TERMINATED_DELTA_RIGHT_BASE_TAG && !rightHalfBase) rightHalfBase = w;
  }
  const leftInner = leftHalfBase!.end;
  const rightInner = rightHalfBase!.start;

  extraWires.push({
    start: leftInner,
    end: rightInner,
    radius: radius,
    segments: 1,
    tag: TERMINATED_DELTA_BRIDGE_TAG,
  });
  loads.push(
    { type: 4, wireTag: TERMINATED_DELTA_BRIDGE_TAG, segmentStart: 1, segmentEnd: 1, param1: R, param2: 0 },
  );

  return { extraWires, loads };
}

function buildFoldedDipoleTermination(R: number, radius: number, wires: Wire[]) {
  const extraWires: Wire[] = [];
  const loads: SegmentLoad[] = [];

  let leftHalfOpp: Wire | undefined;
  let rightHalfOpp: Wire | undefined;
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    if (w.tag === FOLDED_DIPOLE_OPPOSITE_TAG) {
      if (!leftHalfOpp) {
        leftHalfOpp = w;
      } else if (!rightHalfOpp) {
        rightHalfOpp = w;
      }
    }
    if (leftHalfOpp && rightHalfOpp) break;
  }
  const topCenterLeft = leftHalfOpp!.end;
  const topCenterRight = rightHalfOpp!.start;

  extraWires.push({
    start: topCenterLeft,
    end: topCenterRight,
    radius: radius,
    segments: 1,
    tag: FOLDED_DIPOLE_TERM_BRIDGE_TAG,
  });
  loads.push({
    type: 4,
    wireTag: FOLDED_DIPOLE_TERM_BRIDGE_TAG,
    segmentStart: 1,
    segmentEnd: 1,
    param1: R,
    param2: 0,
  });

  return { extraWires, loads };
}

function buildTerminationElements(
  state: Pick<AntennaState, 'antennaType' | 'terminatingResistor' | 'wireRadius'> &
    Partial<Pick<AntennaState, 'groundId' | 'height'>>,
  wires: Wire[],
) {
  const extraWires: Wire[] = [];
  const loads: SegmentLoad[] = [];

  if (state.terminatingResistor > 0) {
    switch (state.antennaType) {
      case 'sloping-v': {
        // Free space has no earth to terminate into.
        if (state.groundId === 'free' || (state.height ?? 1) <= 0) break;
        const { extraWires: ew, loads: l } = buildSlopingVTermination(state.terminatingResistor, state.wireRadius, wires);
        extraWires.push(...ew);
        loads.push(...l);
        break;
      }
      case 'terminated-delta': {
        const { extraWires: ew, loads: l } = buildTerminatedDeltaTermination(state.terminatingResistor, state.wireRadius, wires);
        extraWires.push(...ew);
        loads.push(...l);
        break;
      }
      case 'folded-dipole': {
        const { extraWires: ew, loads: l } = buildFoldedDipoleTermination(state.terminatingResistor, state.wireRadius, wires);
        extraWires.push(...ew);
        loads.push(...l);
        break;
      }
    }
  }

  return { extraWires, loads };
}

export function selectAtuConfig(args: {
  atuEnabled: boolean;
  frequency: number;
  feedlineId: string;
  feedlineLength: number;
  atuMainFeedlineLength: number;
}): AtuMatchConfig | undefined {
  if (!args.atuEnabled) return undefined;
  const preset = findFeedlinePreset(args.feedlineId);
  if (preset.id === 'none') return undefined;
  const mainPreset = findFeedlinePreset('rg213');
  return {
    mainMatchedLossDb: feedlineLossDb(mainPreset, args.frequency, args.atuMainFeedlineLength),
    componentQ: ATU_COMPONENT_Q,
    mainFeedlineId: mainPreset.id,
  };
}

export function selectSimulationInput(state: AntennaState): SimulationInput {
  const wires = buildWires(state);

  let hasShield = false;
  let hasBridge = false;
  for (let i = 0; i < wires.length; i++) {
    const tag = wires[i].tag;
    if (tag === FEEDLINE_SHIELD_TAG) hasShield = true;
    else if (tag === FEED_BRIDGE_TAG) hasBridge = true;
    if (hasShield && hasBridge) break;
  }

  const feedlineSupport = FEEDLINE_SUPPORTED_TYPES.has(state.antennaType);
  const feedlineActive = hasBridge && hasShield && feedlineSupport;

  const excitation = buildExcitation(state, wires, feedlineActive, hasBridge, hasShield);

  const feedlineElements = buildFeedlineElements(state, feedlineActive, hasShield, excitation.segment);
  const { transmissionLines, networks, loads: feedlineLoads } = feedlineElements;
  let loads = feedlineLoads;

  const terminationElements = buildTerminationElements(state, wires);
  wires.push(...terminationElements.extraWires);
  loads = loads.concat(terminationElements.loads.map((load) => ({ ...load, role: 'termination' as const })));

  return {
    wires,
    frequencyMHz: state.frequency,
    ground: buildGroundParams(state),
    conductivitySm: 58e6,
    excitation,
    patternResolution: {
      thetaSteps: 37,
      phiSteps: 72,
    },
    transmissionLines: transmissionLines.length > 0 ? transmissionLines : undefined,
    loads: loads.length > 0 ? loads : undefined,
    networks: networks.length > 0 ? networks : undefined,
  };
}
