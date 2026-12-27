/** Chat skeleton: a full-height thread shape, so opening support never
 *  flashes the lobby layout first. */
export default function ChatLoading() {
  return (
    <div className="flex min-h-[70dvh] flex-1 animate-pulse flex-col" role="status" aria-label="Loading">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <div className="pv-skel h-10 w-10 rounded-full" />
        <div>
          <div className="pv-skel h-4 w-28 rounded" />
          <div className="pv-skel mt-1.5 h-3 w-40 rounded" />
        </div>
      </div>
      <div className="flex-1 space-y-4 p-4">
        <div className="pv-skel h-12 w-3/5 max-w-sm rounded-2xl" />
        <div className="pv-skel ml-auto h-10 w-2/5 max-w-xs rounded-2xl" />
        <div className="pv-skel h-40 w-4/5 max-w-[340px] rounded-2xl" />
      </div>
    </div>
  );
}
