// The 3D canvas: camera + controls + lights + antenna + ground + pattern.
//
// Scene convention (Y-up):
//   +X = east along dipole EW axis
//   +Y = up (altitude)
//   +Z = south (we remap from NEC's +Y north)

import { Canvas } from '@react-three/fiber';
import { OrbitControls, GizmoHelper, GizmoViewport } from '@react-three/drei';
import { Suspense, memo } from 'react';
import { AntennaWire } from './AntennaWire';
import { GroundPlane } from './GroundPlane';
import { RadiationPattern } from './RadiationPattern';
import { useAntennaStore, type ComparisonSnapshot } from '../../store/antennaStore';
import { useShallow } from 'zustand/react/shallow';
import { useFeedMetrics } from '../../hooks/useFeedMetrics';
import { THEME_COLORS } from '../../utils/themeColors';

interface AntennaSceneProps {
  readonly snapshot?: ComparisonSnapshot | null;
}


function useSceneConfiguration(snapshot: ComparisonSnapshot | null) {
  const store = useAntennaStore(useShallow((s) => ({
    liveType: s.antennaType,
    liveLength: s.length,
    liveHeight: s.height,
    liveOrientation: s.orientation,
    liveWireRadius: s.wireRadius,
    liveSegments: s.segments,
    liveGroundId: s.groundId,
    liveResult: s.result,
    liveFeedlineId: s.feedlineId,
    liveFeedlineLength: s.feedlineLength,
    liveFeedlineOffset: s.feedlineOffset,
    liveWhipCounterpoise: s.whipCounterpoise,
    liveVAngle: s.vAngle,
    liveLegSlope: s.legSlope,
    liveFoldedDipoleAperture: s.foldedDipoleAperture,
    liveYagiReflectorRatio: s.yagiReflectorRatio,
    liveYagiDirectorRatio: s.yagiDirectorRatio,
    liveDeltaFeed: s.deltaFeed,
    liveTransformerEnabled: s.transformerEnabled,
    liveTransformerRatio: s.transformerRatio,
    liveFrequency: s.frequency,
    liveDesignFrequency: s.designFrequency,
    liveTerminatingResistor: s.terminatingResistor,
    liveAtuEnabled: s.atuEnabled,
    liveAtuMainFeedlineLength: s.atuMainFeedlineLength,
    showGrid: s.showGrid,
    showAxes: s.showAxes,
    patternScale: s.patternScale,
    dbRange: s.dbRange,
    colorMaxDb: s.colorMaxDb,
    colormap: s.colormap,
    theme: s.theme,
  })));

  const type = snapshot?.antennaType ?? store.liveType;
  const length = snapshot?.length ?? store.liveLength;
  const height = snapshot?.height ?? store.liveHeight;
  const orientation = snapshot?.orientation ?? store.liveOrientation;
  const wireRadius = snapshot?.wireRadius ?? store.liveWireRadius;
  const segments = snapshot?.segments ?? store.liveSegments;
  const groundId = snapshot?.groundId ?? store.liveGroundId;
  const result = snapshot?.result ?? store.liveResult;
  const feedlineId = snapshot?.feedlineId ?? store.liveFeedlineId;
  const feedlineLength = snapshot?.feedlineLength ?? store.liveFeedlineLength;
  const feedlineOffset = snapshot?.feedlineOffset ?? store.liveFeedlineOffset;
  const whipCounterpoise = snapshot?.whipCounterpoise ?? store.liveWhipCounterpoise;
  const vAngle = snapshot?.vAngle ?? store.liveVAngle;
  const legSlope = snapshot?.legSlope ?? store.liveLegSlope;
  const foldedDipoleAperture = snapshot?.foldedDipoleAperture ?? store.liveFoldedDipoleAperture;
  const yagiReflectorRatio = snapshot?.yagiReflectorRatio ?? store.liveYagiReflectorRatio;
  const yagiDirectorRatio = snapshot?.yagiDirectorRatio ?? store.liveYagiDirectorRatio;
  const deltaFeed = snapshot ? (snapshot.deltaFeed ?? 'apex') : store.liveDeltaFeed;
  const frequency = snapshot?.frequency ?? store.liveFrequency;

  const designFrequency = snapshot?.designFrequency ?? store.liveDesignFrequency;
  const terminatingResistor = snapshot?.terminatingResistor ?? store.liveTerminatingResistor;
  const transformerEnabled = snapshot?.transformerEnabled ?? store.liveTransformerEnabled;
  const transformerRatio = snapshot?.transformerRatio ?? store.liveTransformerRatio;
  const atuEnabled = snapshot?.atuEnabled ?? store.liveAtuEnabled;
  const atuMainFeedlineLength = snapshot?.atuMainFeedlineLength ?? store.liveAtuMainFeedlineLength;
  const metrics = useFeedMetrics({
    antennaType: type, length, height, groundId, frequency, feedlineId, feedlineLength, feedlineOffset,
    transformerEnabled, transformerRatio, atuEnabled, atuMainFeedlineLength,
  }, result)?.metrics;
  const realizedGainOffsetDb = result && metrics?.displayedRealizedGainDbi !== undefined
    ? metrics.displayedRealizedGainDbi - result.maxGainDbi : 0;

  return {
    type,
    length,
    height,
    orientation,
    wireRadius,
    segments,
    groundId,
    result,
    feedlineId,
    feedlineLength,
    feedlineOffset,
    whipCounterpoise,
    vAngle,
    legSlope,
    foldedDipoleAperture,
    yagiReflectorRatio,
    yagiDirectorRatio,
    deltaFeed,
    frequency,
    designFrequency,
    terminatingResistor,
    transformerEnabled,
    realizedGainOffsetDb,
    showGrid: store.showGrid,
    showAxes: store.showAxes,
    patternScale: store.patternScale,
    dbRange: store.dbRange,
    colorMaxDb: store.colorMaxDb,
    colormap: store.colormap,
    theme: store.theme,
  };
}

function SceneContents({ snapshot = null }: AntennaSceneProps) {
  const config = useSceneConfiguration(snapshot);

  return (
    <>
      <color attach="background" args={[THEME_COLORS[config.theme].background]} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[15, 25, 10]} intensity={1.15} castShadow />
      <directionalLight position={[-10, 8, -8]} intensity={0.45} />

      <Suspense fallback={null}>
        <GroundPlane groundId={config.groundId} height={config.height} showGrid={config.showGrid} antennaType={config.type} />
        <AntennaWire
          type={config.type}
          length={config.length}
          height={config.height}
          orientation={config.orientation}
          wireRadius={config.wireRadius}
          segments={config.segments}
          feedlineId={config.feedlineId}
          feedlineLength={config.feedlineLength}
          feedlineOffset={config.feedlineOffset}
          whipCounterpoise={config.whipCounterpoise}
          vAngle={config.vAngle}
          legSlope={config.legSlope}
          frequency={config.frequency}
          designFrequency={config.designFrequency}
          groundId={config.groundId}
          terminatingResistor={config.terminatingResistor}
          transformerEnabled={config.transformerEnabled}
          foldedDipoleAperture={config.foldedDipoleAperture}
          yagiReflectorRatio={config.yagiReflectorRatio}
          yagiDirectorRatio={config.yagiDirectorRatio}
          deltaFeed={config.deltaFeed}
        />
        <RadiationPattern
          result={config.result}
          originY={config.type === 'inverted-l' ? 0 : config.height}
          patternScale={config.patternScale}
          dbRange={config.dbRange}
          colorMaxDb={config.colorMaxDb}
          colormap={config.colormap}
          realizedGainOffsetDb={config.realizedGainOffsetDb}
        />
      </Suspense>

      {config.showAxes && <axesHelper args={[6]} />}

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        target={[0, config.height, 0]}
      />
      <GizmoHelper alignment="bottom-right" margin={[80, 80]}>
        <GizmoViewport axisColors={['#ff4466', '#44cc66', '#4488ff']} labelColor="white" />
      </GizmoHelper>
    </>
  );
}

// Memoised so App re-rendering (`loading` toggles twice per solve) does not
// re-render the Canvas, which re-renders the whole scene graph and requests a
// new WebGL frame. The scene reads everything else from the store itself.
export const AntennaScene = memo(function AntennaScene({ snapshot = null }: AntennaSceneProps) {
  return (
    <Canvas
      role="img"
      aria-label="Interactive 3D visualisation of the HF antenna radiation pattern"
      camera={{ position: [18, 12, 22], fov: 45, near: 0.1, far: 1000 }}
      // Nothing in the scene animates on its own, so draw a frame only when
      // something changes (props, resize, OrbitControls including its damping,
      // the gizmo's camera animation) instead of 60 times a second while idle.
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false }}
      style={{ background: 'var(--bg-canvas)' }}
    >
      {/* SEO: R3F Canvas renders a WebGL node which is invisible to search engines.
          Adding role="img" and an aria-label provides critical context. */}
      <SceneContents snapshot={snapshot} />
    </Canvas>
  );
});
