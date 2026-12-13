/** Sample stencil drawings (from the mockups) used on Welcome and as placeholders. */
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { colors } from '@/lib/theme';

type Props = { size?: number; color?: string; strokeWidth?: number };

export function RoseArt({ size = 124, color = colors.line, strokeWidth = 2.6 }: Props) {
  return (
    <Svg width={size} height={size * 1.1} viewBox="0 0 200 220">
      <G fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M100 70 C 92 70, 92 82, 100 82 C 108 82, 110 72, 103 66 C 94 60, 84 68, 85 80" />
        <Path d="M85 80 C 80 96, 94 106, 108 100 C 120 94, 120 74, 110 64" />
        <Path d="M86 64 C 70 66, 66 90, 76 104 C 84 114, 100 116, 112 110" />
        <Path d="M110 62 C 126 60, 136 80, 130 96 C 126 108, 118 112, 112 110" />
        <Path d="M86 64 C 90 52, 108 50, 116 58 C 120 62, 118 66, 110 64" />
        <Path d="M76 104 C 80 122, 120 124, 130 96" />
        <Path d="M102 121 C 100 150, 98 180, 100 212" />
        <Path d="M100 160 C 84 150, 66 154, 58 166 C 72 172, 90 170, 100 160 Z M 100 160 C 86 160, 72 162, 60 166" />
        <Path d="M101 184 C 116 172, 134 174, 142 184 C 130 192, 112 192, 101 184 Z M 101 184 C 116 182, 128 182, 140 184" />
        <Path d="M99 140 l -6 -3 M 101 198 l 6 -3" />
      </G>
    </Svg>
  );
}

export function DogArt({ size = 100, color = colors.line, strokeWidth = 3 }: Props) {
  return (
    <Svg width={size} height={size * 1.1} viewBox="0 0 200 220">
      <G fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M66 75 C 80 50, 120 50, 134 75" />
        <Path d="M62 72 C 56 110, 60 150, 80 176 C 92 190, 108 190, 120 176 C 140 150, 144 110, 138 72" />
        <Path d="M64 70 C 40 60, 24 92, 30 132 C 34 147, 47 140, 53 121 C 57 105, 61 90, 66 76" />
        <Path d="M136 70 C 160 60, 176 92, 170 132 C 166 147, 153 140, 147 121 C 143 105, 139 90, 134 76" />
        <Path d="M72 95 Q 82 88 92 95" />
        <Path d="M108 95 Q 118 88 128 95" />
        <Circle cx="82" cy="106" r="6.5" fill={color} stroke="none" />
        <Circle cx="118" cy="106" r="6.5" fill={color} stroke="none" />
        <Circle cx="84" cy="104" r="1.8" fill={colors.paper} stroke="none" />
        <Circle cx="120" cy="104" r="1.8" fill={colors.paper} stroke="none" />
        <Path d="M78 128 C 84 122, 116 122, 122 128" />
        <Path d="M90 140 C 90 132, 110 132, 110 140 C 110 147, 100 152, 100 152 C 100 152, 90 147, 90 140 Z" />
        <Path d="M100 152 L 100 160 M 100 160 C 94 168, 85 166, 82 160 M 100 160 C 106 168, 115 166, 118 160" />
        <Path d="M100 60 L 100 71 M 92 62 L 94 71 M 108 62 L 106 71 M 70 140 l -6 6 M 130 140 l 6 6 M 74 152 l -5 7 M 126 152 l 5 7" />
        <Path d="M80 180 C 76 196, 70 206, 62 218 M 120 180 C 124 196, 130 206, 138 218 M 92 198 l 4 9 M 108 198 l -4 9 M 100 194 l 0 11" />
      </G>
    </Svg>
  );
}

export function GeoArt({ size = 100, color = colors.line, strokeWidth = 3 }: Props) {
  return (
    <Svg width={size} height={size * 1.1} viewBox="0 0 200 220">
      <G fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <Circle cx="100" cy="110" r="72" />
        <Circle cx="100" cy="110" r="56" />
        <Path d="M100 54 L 148.5 138 L 51.5 138 Z" />
        <Path d="M100 166 L 51.5 82 L 148.5 82 Z" />
        <Circle cx="100" cy="110" r="18" />
        <Path d="M100 38 V 54 M 100 166 V 182 M 28 110 H 44 M 156 110 H 172" />
        <Circle cx="100" cy="110" r="3" fill={color} />
      </G>
    </Svg>
  );
}

export function LogoMark({ size = 28, accent = colors.accent }: { size?: number; accent?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      <Rect x="1" y="1" width="26" height="26" rx="8" fill="none" stroke={accent} strokeWidth="2" />
      <Path d="M7 19 C 11 8, 15 22, 21 9" fill="none" stroke={colors.bone} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}
