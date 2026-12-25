/** Stroke icons drawn inline so they match the mockups on both platforms. */
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { colors } from '@/lib/theme';

type PasswordIcon = 'eye' | 'eyeOff';

export type IconName = PasswordIcon
  | 'camera' | 'photos' | 'file' | 'plus' | 'library' | 'user' | 'gear' | 'back' | 'close'
  | 'erase' | 'pen' | 'check' | 'printer' | 'undo' | 'chevron' | 'face' | 'sparkle' | 'trash' | 'share' | 'bold' | 'search' | 'more';

export function Icon({ name, size = 22, color = colors.bone, strokeWidth = 1.8 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const p = { fill: 'none', stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'camera' && (<><Path {...p} d="M4 8h3l2-3h6l2 3h3v11H4z" /><Circle {...p} cx="12" cy="13" r="3.5" /></>)}
      {name === 'eye' && (<><Path {...p} d="M2.5 12C5 7.5 8.3 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-5.8 6.5-9.5 6.5S5 16.5 2.5 12z" /><Circle {...p} cx="12" cy="12" r="3" /></>)}
      {name === 'eyeOff' && (<><Path {...p} d="M2.5 12C5 7.5 8.3 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-5.8 6.5-9.5 6.5S5 16.5 2.5 12z" /><Circle {...p} cx="12" cy="12" r="3" /><Path {...p} d="M4 4l16 16" /></>)}
      {name === 'photos' && (<><Rect {...p} x="3.5" y="4.5" width="17" height="15" rx="3" /><Path {...p} d="M3.5 16l5-5 4 4 3-3 5 5" /><Circle {...p} cx="15.5" cy="9" r="1.5" /></>)}
      {name === 'file' && (<><Path {...p} d="M6 3.5h8l4 4v13H6z" /><Path {...p} d="M14 3.5v4h4" /></>)}
      {name === 'plus' && <Path {...p} d="M12 5v14M5 12h14" />}
      {name === 'library' && (<><Rect {...p} x="4" y="4" width="7" height="7" rx="2" /><Rect {...p} x="13" y="4" width="7" height="7" rx="2" /><Rect {...p} x="4" y="13" width="7" height="7" rx="2" /><Rect {...p} x="13" y="13" width="7" height="7" rx="2" /></>)}
      {name === 'user' && (<><Circle {...p} cx="12" cy="8.5" r="3.5" /><Path {...p} d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" /></>)}
      {name === 'gear' && (<><Circle {...p} cx="12" cy="12" r="3" /><Path {...p} d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></>)}
      {name === 'back' && <Path {...p} d="M15 5l-7 7 7 7" />}
      {name === 'chevron' && <Path {...p} d="M9 5l7 7-7 7" />}
      {name === 'close' && <Path {...p} d="M6 6l12 12M18 6L6 18" />}
      {name === 'erase' && (<><Path {...p} d="M8 19l-4-4 9.5-9.5a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19z" /><Path {...p} d="M8 19h12M9 10l5 5" /></>)}
      {name === 'pen' && (<><Path {...p} d="M4 20l1-5L16 4l4 4L9 19z" /><Path {...p} d="M14 6l4 4" /></>)}
      {name === 'check' && <Path {...p} d="M5 12.5l4.5 4.5L19 7.5" />}
      {name === 'printer' && (<><Path {...p} d="M7 9V4h10v5" /><Rect {...p} x="4" y="9" width="16" height="7" rx="2" /><Path {...p} d="M7 14h10v6H7z" /></>)}
      {name === 'undo' && (<><Path {...p} d="M9 7L4.5 11.5 9 16" /><Path {...p} d="M5 11.5h9a5 5 0 0 1 0 10h-3" /></>)}
      {name === 'face' && (<><Circle {...p} cx="12" cy="12" r="8.5" /><Circle cx="9" cy="10.5" r="1.1" fill={color} /><Circle cx="15" cy="10.5" r="1.1" fill={color} /><Path {...p} d="M8.5 14.5c2 2 5 2 7 0" /></>)}
      {name === 'sparkle' && <Path {...p} d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />}
      {name === 'trash' && (<><Path {...p} d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" /></>)}
      {name === 'bold' && (<><Path {...p} d="M19.5 4.5l-8 8" /><Path {...p} d="M11.5 12.5c-2.5-1-5 .5-5 3 0 1.8-1 3-2.5 4 3.5.5 7-.5 8-3 .5-1.4.3-2.8-.5-4z" /></>)}
      {name === 'search' && (<><Circle {...p} cx="10.5" cy="10.5" r="6.5" /><Path {...p} d="M15.5 15.5L20.5 20.5" /></>)}
      {name === 'more' && (<><Circle cx="5.5" cy="12" r="1.7" fill={color} /><Circle cx="12" cy="12" r="1.7" fill={color} /><Circle cx="18.5" cy="12" r="1.7" fill={color} /></>)}
      {name === 'share' && (<><Path {...p} d="M12 15V3.5M7.5 8L12 3.5 16.5 8" /><Path {...p} d="M5 12v8h14v-8" /></>)}
    </Svg>
  );
}
