import { useId } from "react";
import { graphiteEnabled } from "../graphite/TitleBar";

// Seven vector paths exported from the reusable Conclave Studio logo in Pencil.
const SEATS = [
  { transform: "translate(22.3331 3.3666)",
    d: "M10.537 .034c.774-.055 1.562-.035 2.337 .002 2.509 .122 9.744 1.177 11.302 2.938 .331 .374 .539 .858 .494 1.363-.05 .555-.382 1.131-.811 1.48-.333 .27-.838 .469-1.271 .446-.895-.049-2.068-.638-2.943-.908-1.705-.526-3.46-.952-5.24-1.115-.231-.048-1.083-.09-1.345-.104-2.772-.135-5.548 .157-8.23 .867-.922 .246-1.867 .706-2.792 .813-1.78 .204-2.696-2.158-1.492-3.375 .707-.716 1.884-.971 2.81-1.248 2.36-.705 4.735-1.001 7.181-1.159z" },
  { transform: "translate(58.4088 22.3848)",
    d: "M2.736 .001c.661-.017 1.646 .259 1.903 .949 2.806 7.527 2.611 16.213-.74 23.542-.318 .697-.871 .954-1.562 1.138-1.515-.053-2.742-1.157-2.211-2.63 .68-1.888 1.421-3.563 1.855-5.554 .816-3.813 .777-7.759-.115-11.554-.224-.986-.502-1.886-.777-2.852-.216-.761-.356-1.333 .084-2.037 .396-.633 .87-.84 1.563-1.002z" },
  { transform: "translate(35.9296 50.457)",
    d: "M20.007 .003c2.058-.094 3.146 1.96 1.744 3.583-4.89 5.658-12.01 9.664-19.469 10.564-2.192 .343-3.204-2.755-1.211-3.788 .601-.311 1.806-.434 2.517-.572 .771-.144 1.532-.332 2.282-.562 2.938-.925 5.705-2.326 8.19-4.146 1.167-.85 2.301-1.876 3.335-2.883 .933-.906 1.262-1.84 2.612-2.196z" },
  { transform: "translate(9.7152 50.4535)",
    d: "M1.676 .007c1.736-.106 2.14 1.024 3.235 2.13 .48 .485 .983 .941 1.497 1.395 3.138 2.799 6.886 4.829 10.945 5.928 1.528 .414 4.323 .401 4.903 1.996 .179 .5 .151 1.052-.078 1.531-.332 .684-.782 .948-1.466 1.177-2.584 .117-8.057-1.829-10.421-3.031-3.164-1.621-6.041-3.748-8.517-6.297-.584-.593-1.431-1.409-1.666-2.211-.396-1.344 .335-2.221 1.568-2.618z" },
  { transform: "translate(3 25.1744)",
    d: "M2.59 .004c1.107-.066 2.342 .678 2.325 1.811-.021 1.344-.565 2.869-.712 4.258-.434 4.083 .002 8.367 1.547 12.189 .72 1.78 1.717 3.567-.797 4.49-1.414 .187-2.017-.436-2.524-1.69-.552-1.366-1.052-2.719-1.422-4.15-1.145-4.345-1.316-8.889-.5-13.308 .273-1.513 .355-3.166 2.083-3.6z" },
  { transform: "translate(6.6684 8.4792)",
    d: "M10.467 .014c.493-.044 1.01 .009 1.448 .254 .458 .256 .82 .72 .954 1.227 .142 .539 .039 1.113-.242 1.59-.299 .508-3.181 2.654-3.861 3.286-1.453 1.334-2.748 2.831-3.859 4.461-.8 1.151-1.201 2.394-2.522 2.749-2.003 .18-2.976-1.537-2.006-3.235 2.113-3.699 5.105-6.867 8.517-9.4 .545-.404 .912-.716 1.571-.932z" },
  { transform: "translate(48.707 7.1364)",
    d: "M6.134 .018c3.66-.271 6.842 2.486 7.096 6.147 .255 3.661-2.516 6.831-6.178 7.069-3.639 .236-6.783-2.513-7.036-6.151-.253-3.637 2.481-6.795 6.118-7.065z" },
];

export function Logo({ size = 88, className, animated = false, decorative = false, markOnly = false }: {
  size?: number;
  className?: string;
  animated?: boolean;
  decorative?: boolean;
  markOnly?: boolean;
}) {
  const tile = useId();
  if (!graphiteEnabled()) return <ClassicLogo size={size} className={className} decorative={decorative} />;
  return (
    <svg width={size} height={size} viewBox={markOnly ? "22 22 68 68" : "0 0 112 112"} role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "Conclave Studio"} aria-hidden={decorative || undefined}
      className={`studio-logo ${animated ? "studio-logo-assemble" : ""} ${className ?? ""}`}>
      {!markOnly && <>
        <defs>
          <linearGradient id={tile} x2="0" y2="100%">
            <stop stopColor="#2e2823" />
            <stop offset="1" stopColor="#181715" />
          </linearGradient>
        </defs>
        <rect x="0.5" y="0.5" width="111" height="111" rx="27.5" fill={`url(#${tile})`} stroke="#5a4332" />
      </>}
      <g transform="translate(22 22)" fill="var(--logo-ink)">
        {SEATS.map(({ transform, d }, index) => (
          <g className="studio-logo-seat" key={transform} style={animated ? { animationDelay: `${300 + index * 60}ms` } : undefined}>
            <path transform={transform} d={d} />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Studio's mark, drawn like the app icon: three steps and the pulse that asks for the PO. */
function ClassicLogo({ size = 88, className, decorative }: { size?: number; className?: string; decorative?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" role={decorative ? undefined : "img"} aria-label={decorative ? undefined : "Conclave Studio"} aria-hidden={decorative || undefined} className={className}>
      <rect width="96" height="96" rx="24" fill="var(--accent)" />
      {[
        [20, 25],
        [35, 39],
        [50, 53],
      ].map(([x, y]) => (
        <rect key={x} x={x} y={y} width="28" height="20" rx="4.5" fill="#FFFFFF" />
      ))}
      <circle cx="73" cy="35" r="5" fill="var(--pulse)" />
    </svg>
  );
}
