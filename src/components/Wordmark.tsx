// Text placeholder until the UK SERVICES logo is supplied: replace the contents of this
// component (or swap in an <Image>) and every page picks it up.
export default function Wordmark({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const light = tone === "light";
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className={`grid h-10 w-10 place-items-center rounded-xl text-sm font-bold tracking-tight ${
          light ? "bg-white text-brand-900" : "bg-brand-800 text-white"
        }`}
      >
        UK
      </span>
      <span className="leading-tight">
        <span className={`block text-base font-semibold tracking-wide ${light ? "text-white" : "text-brand-900"}`}>
          UK SERVICES
        </span>
        <span className={`block text-xs ${light ? "text-brand-200" : "text-slate-500"}`}>Webmail</span>
      </span>
    </div>
  );
}
