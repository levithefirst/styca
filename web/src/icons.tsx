// Small hand-drawn icon set, 24px grid, 2px stroke. Decorative unless labeled.
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, ...rest }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      {children}
    </svg>
  );
}

export const Check = (p: P) => (<Svg {...p}><path d="M4 12.5l5 5L20 6.5" /></Svg>);
export const StopIcon = (p: P) => (<Svg {...p}><rect x="5" y="5" width="14" height="14" rx="2" /></Svg>);
export const PauseIcon = (p: P) => (<Svg {...p}><path d="M9 5v14M15 5v14" /></Svg>);
export const PlayIcon = (p: P) => (<Svg {...p}><path d="M7 4.5v15l12-7.5z" /></Svg>);
export const Power = (p: P) => (<Svg {...p}><path d="M12 3v8" /><path d="M6.3 7.2a8 8 0 1 0 11.4 0" /></Svg>);
export const Clock = (p: P) => (<Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Svg>);
export const External = (p: P) => (<Svg {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Svg>);
export const Copy = (p: P) => (<Svg {...p}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></Svg>);
export const Download = (p: P) => (<Svg {...p}><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" /></Svg>);
export const Alert = (p: P) => (<Svg {...p}><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17.2v.3" /></Svg>);
export const Sun = (p: P) => (<Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" /></Svg>);
export const Moon = (p: P) => (<Svg {...p}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" /></Svg>);
export const Menu = (p: P) => (<Svg {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Svg>);
export const Close = (p: P) => (<Svg {...p}><path d="M6 6l12 12M18 6L6 18" /></Svg>);
export const Bolt = (p: P) => (<Svg {...p}><path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" /></Svg>);
export const XLogo = (p: P) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">
    <path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.3L5.3 21H2.2l7.2-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z" />
  </svg>
);
