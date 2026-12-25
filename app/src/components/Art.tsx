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

/** Google's "G", in its own colours as their sign-in branding rules ask. */
export function GoogleMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

export function AppleMark({ size = 20, color = '#000000' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path fill={color} d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </Svg>
  );
}
