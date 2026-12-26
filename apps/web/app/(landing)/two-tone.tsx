/** A section's heading: what it is, then the rest of the sentence in grey at the same size. */
export function TwoTone({
  id,
  title,
  rest,
  className = "",
}: {
  id: string;
  title: string;
  rest: string;
  className?: string;
}) {
  return (
    <h2
      id={id}
      className={`text-[32px] leading-[1.1] font-medium tracking-[-0.03em] sm:text-[44px] ${className}`}
    >
      {title} <span className="block text-muted-foreground">{rest}</span>
    </h2>
  );
}
