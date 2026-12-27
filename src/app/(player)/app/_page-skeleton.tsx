/** Loading skeleton for list pages (My Games, Wallet, Profile, Deposit). */
export default function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl animate-pulse px-4 pt-5 md:pt-7" role="status" aria-label="Loading">
      <div className="pv-skel h-7 w-44 rounded-lg" />
      <div className="pv-skel mt-2 h-4 w-60 rounded-lg" />
      <div className="pv-skel mt-6 h-14 rounded-2xl" />
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="pv-skel mt-3 h-20 rounded-2xl" />
      ))}
    </div>
  );
}
