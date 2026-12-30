// The few line icons the app draws itself (react-native-svg, so no icon dependency).
import Svg, { Path } from "react-native-svg";

const PATHS = {
  home: "M3 11l9-7 9 7v9H3z",
  progress: "M4 19V11M10 19V6M16 19v-9M22 19H2",
  more: "M4 6h16M4 12h16M4 18h16",
  sync: "M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4",
  target: "M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
  chevron: "M6 9l6 6 6-6",
  tick: "M5 12.5l4.5 4.5L19 7.5",
  person: "M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8M4 21c.8-4 4-6 8-6s7.2 2 8 6",
  calendar: "M4 6h16v15H4zM4 10.5h16M8 3v5M16 3v5",
  flame: "M12 3c.8 3.6 6 6 6 11.2a6 6 0 0 1-12 0c0-2.4 1-4 2.6-5.4c0 2 .9 3.2 2.1 3.2c1.8-2 2-5.6 1.3-9z",
  heart: "M12 20.5C6.2 16.6 3 13.2 3 9.3a4.6 4.6 0 0 1 9-1.6a4.6 4.6 0 0 1 9 1.6c0 3.9-3.2 7.3-9 11.2z",
  heartPulse: "M12 20.5C6.2 16.6 3 13.2 3 9.3a4.6 4.6 0 0 1 9-1.6a4.6 4.6 0 0 1 9 1.6c0 3.9-3.2 7.3-9 11.2zM4 12.5h4.5l1.8-3l3 6l1.7-3h5",
  footprints: "M4 14.5V11c0-3.5 1-7 3.3-7S10 6.5 10 9.5c0 2-.8 3-.8 5zM4.2 17h5v1a2.5 2.5 0 0 1-5 0zM14 18.5V15c0-2-.8-3-.8-5c0-3 .4-5.5 2.7-5.5s3.3 3.5 3.3 7v7zM14 20.5h5v.2a2.5 2.5 0 0 1-5 0z",
  wave: "M2 12c1.7-6 3.3-6 5 0s3.3 6 5 0s3.3-6 5 0s3.3 6 5 0",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  bolt: "M13 2.5L4.5 14H11l-1 7.5L18.5 10H12z",
  dial: "M5 19a9.5 9.5 0 1 1 14 0M12 13l4-4.5M10.5 13a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  download: "M12 3v12M7 10l5 5l5-5M4 16v4h16v-4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  message: "M4 4h16v12H9l-5 4zM8 9h8M8 12h5",
  book: "M3 5h6a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v11a2 2 0 0 1 2-2h7z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, color, size = 18, width = 2 }: { name: IconName; color: string; size?: number; width?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      <Path d={PATHS[name]} />
    </Svg>
  );
}
