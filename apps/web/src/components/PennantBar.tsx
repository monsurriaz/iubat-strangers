export function PennantBar() {
  return (
    <div aria-hidden="true" className="flex h-1.5 w-full overflow-hidden">
      <span className="h-full w-2/3 bg-brand-primary" />
      <span className="h-full w-1/3 bg-brand-accent" />
    </div>
  );
}
