/** Studio's mark, drawn like the app icon: three steps and the pulse that asks for the PO. */
export function Logo({ size = 88, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" role="img" aria-label="Conclave Studio" className={className}>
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
