/** Design tokens, taken from the Tracery mockups canvas. */
export const colors = {
  ink: '#0F0E0D', // app ground
  surface: '#1A1816', // cards
  surfaceAlt: '#1D1B19',
  border: '#2C2925',
  borderStrong: '#3A3631',
  bone: '#F2ECE3', // primary text
  boneDim: '#C9C1B6',
  muted: '#B5AEA4',
  subtle: '#A8A096',
  faint: '#8F887E',
  accent: '#A594FF', // "transfer purple"
  accentText: '#B9ABFF',
  accentSoft: '#D6CDFF',
  accentInk: '#15112A', // text on accent
  accentWash: '#241F3D',
  accentSelected: '#1F1B33',
  paper: '#F4EFE6', // stencil paper
  line: '#4B3FA8', // stencil line colour on screen
  danger: '#E0563B',
  warning: '#E8A33D',
  good: '#A9C95A',
  success: '#5CC489',
  white: '#FFFFFF',
} as const;

export const fonts = {
  display: 'BricolageGrotesque_700Bold',
  displaySemi: 'BricolageGrotesque_600SemiBold',
  body: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  serif: 'Newsreader_400Regular', // sign-in tagline
} as const;

export const radius = { sm: 10, md: 14, lg: 18, xl: 22, pill: 99 } as const;
