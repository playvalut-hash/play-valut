/**
 * Shared login backdrop: the Play Valut casino artwork, served as
 * pre-sized WebP (640w mobile / 1024w tablet / 1600w desktop) so the
 * browser downloads only what the screen needs. Preloaded with a
 * responsive imagesrcset, painted behind a readability overlay, and
 * the form card sits centered over it (Game Vault style).
 */
export default function LoginBackground() {
  return (
    <>
      <link
        rel="preload"
        as="image"
        type="image/webp"
        imageSrcSet="/login-bg-640.webp 640w, /login-bg-1024.webp 1024w, /login-bg-1600.webp 1600w"
        imageSizes="100vw"
        fetchPriority="high"
      />
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP srcset; next/image would re-encode on the server */}
        <img
          src="/login-bg-1024.webp"
          srcSet="/login-bg-640.webp 640w, /login-bg-1024.webp 1024w, /login-bg-1600.webp 1600w"
          sizes="100vw"
          alt=""
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover object-center"
        />
        {/* Readability overlay: darkens edges, keeps artwork visible */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 90% 80% at 50% 45%, rgba(3,26,19,0.18) 0%, rgba(3,26,19,0.55) 78%, rgba(3,26,19,0.82) 100%), linear-gradient(to bottom, rgba(3,26,19,0.25), transparent 30%, transparent 65%, rgba(3,26,19,0.55))",
          }}
        />
      </div>
    </>
  );
}
