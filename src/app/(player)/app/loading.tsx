/**
 * Route loading skeleton for the player app: paints instantly inside the
 * shell (navigation stays live) while the page's data streams in. Same
 * grid as the lobby, so nothing jumps when the games arrive.
 */
export default function PlayerLoading() {
  return (
    <div className="animate-pulse px-4 pt-4 md:pt-6" role="status" aria-label="Loading">
      <div className="pv-skel h-40 rounded-3xl sm:h-52" />
      <div className="pv-skel mt-4 h-[60px] rounded-2xl" />
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] md:gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-2xl border border-line">
            <div className="pv-skel aspect-square" />
            <div className="p-3">
              <div className="pv-skel h-3.5 w-4/5 rounded" />
              <div className="pv-skel mt-2 h-2.5 w-3/5 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
