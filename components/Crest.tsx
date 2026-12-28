import React from 'react';
import { Platform } from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

const SHIELD = 'M512 108 L828 202 L828 508 C828 694 666 844 512 914 C358 844 196 694 196 508 L196 202 Z';
const SHIELD_INNER = 'M512 142 L800 225 L800 510 C800 676 650 812 512 876 C374 812 224 676 224 510 L224 225 Z';

function polar(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const a = (angleDeg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function polygonPoints(cx: number, cy: number, r: number, sides: number, rotationDeg: number): string {
  return Array.from({ length: sides }, (_, i) => {
    const [x, y] = polar(cx, cy, r, rotationDeg + (360 / sides) * i);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

const LATTICE_LINES = (() => {
  const lines: Array<{ x1: number; y1: number; x2: number; y2: number; key: string }> = [];
  for (let offset = -900; offset <= 1600; offset += 62) {
    lines.push({ x1: offset, y1: 100, x2: offset + 820, y2: 920, key: `a${offset}` });
    lines.push({ x1: offset, y1: 100, x2: offset - 820, y2: 920, key: `b${offset}` });
  }
  return lines;
})();

const BALL_PATCHES = Array.from({ length: 5 }, (_, i) => {
  const angle = -90 + i * 72;
  const [ox, oy] = polar(512, 452, 92, angle + 36);
  const [sx, sy] = polar(512, 452, 40, angle);
  return {
    key: `patch-${i}`,
    points: polygonPoints(ox, oy, 31, 5, angle + 18),
    seam: { x1: sx, y1: sy, x2: ox, y2: oy },
  };
});

const STAR_POINTS = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const [x, y] = polar(512, 252, i % 2 === 0 ? 30 : 13, -90 + i * 36);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
})();

export function Crest({ size = 64 }: { size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      {...(Platform.OS === 'web' ? {} : { accessible: true })}
      accessibilityLabel="Baklava United FC arması"
    >
      <Defs>
        <LinearGradient id="crestGold" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#F3D98D" />
          <Stop offset="0.45" stopColor="#D8B45A" />
          <Stop offset="1" stopColor="#8E6E2B" />
        </LinearGradient>
        <LinearGradient id="crestShield" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#173322" />
          <Stop offset="0.55" stopColor="#0D1B13" />
          <Stop offset="1" stopColor="#07100B" />
        </LinearGradient>
        <RadialGradient id="crestBall" cx="0.36" cy="0.3" r="0.85">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="0.5" stopColor="#F6F5EE" />
          <Stop offset="1" stopColor="#D8B45A" />
        </RadialGradient>
        <ClipPath id="crestInnerClip">
          <Path d={SHIELD_INNER} />
        </ClipPath>
        <ClipPath id="crestBallClip">
          <Circle cx="512" cy="452" r="118" />
        </ClipPath>
      </Defs>

      <Path d={SHIELD} fill="url(#crestGold)" />
      <Path d={SHIELD_INNER} fill="url(#crestShield)" />

      <G clipPath="url(#crestInnerClip)">
        {LATTICE_LINES.map((line) => (
          <Line key={line.key} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke="#D8B45A" strokeWidth="2.4" opacity={0.22} />
        ))}
      </G>

      <Path d={SHIELD_INNER} fill="none" stroke="#D8B45A" strokeWidth="4" opacity={0.5} />
      <Polygon points={STAR_POINTS} fill="url(#crestGold)" />
      <Polygon points={polygonPoints(432, 255, 10, 4, 0)} fill="#D8B45A" opacity={0.8} />
      <Polygon points={polygonPoints(592, 255, 10, 4, 0)} fill="#D8B45A" opacity={0.8} />

      <Circle cx="512" cy="456" r="123" fill="#07100B" opacity={0.5} />
      <Circle cx="512" cy="452" r="118" fill="url(#crestBall)" stroke="#F3D98D" strokeWidth="5" />
      <G clipPath="url(#crestBallClip)">
        {BALL_PATCHES.map((patch) => (
          <React.Fragment key={patch.key}>
            <Polygon points={patch.points} fill="#07100B" opacity={0.92} />
            <Line x1={patch.seam.x1} y1={patch.seam.y1} x2={patch.seam.x2} y2={patch.seam.y2} stroke="#07100B" strokeWidth="7" opacity={0.8} />
          </React.Fragment>
        ))}
        <Polygon points={polygonPoints(512, 452, 42, 5, -90)} fill="#07100B" />
        <Polygon points={polygonPoints(512, 452, 28, 5, -90)} fill="#173322" opacity={0.75} />
      </G>

      <Rect x="326" y="646" width="372" height="92" rx="22" fill="#07100B" stroke="url(#crestGold)" strokeWidth="6" />
      <SvgText
        x="512"
        y="707"
        fill="#E9C979"
        fontFamily="serif"
        fontWeight="700"
        fontSize="54"
        letterSpacing="5"
        textAnchor="middle"
      >
        BUFC
      </SvgText>
      <Polygon points="512,856 526,876 512,896 498,876" fill="url(#crestGold)" />
    </Svg>
  );
}
