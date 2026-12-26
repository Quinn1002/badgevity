/**
 * Suspense fallbacks that hold the shape of the page being loaded
 * (R3-U5): the album gets its header block and a shelf of tiles, the
 * badge page gets a hero-sized block where the medal lands, Settings
 * gets its card. A bare "Loading…" line used to render first and the
 * real content then shoved the page around when it arrived.
 */
export function AlbumLoading() {
  return (
    <div aria-hidden="true" style={{ padding: "10px 0 8px" }}>
      <div className="skel" style={{ width: 180, height: 34 }} />
      <div className="skel" style={{ width: 150, height: 20, marginTop: 10 }} />
      <div className="skel" style={{ height: 8, borderRadius: 4, marginTop: 14 }} />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
          gap: "22px 18px",
          marginTop: 44,
        }}
      >
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skel" style={{ height: 150 }} />
        ))}
      </div>
    </div>
  );
}

export function DetailLoading() {
  return (
    <div aria-hidden="true" style={{ marginTop: 28 }}>
      <div
        className="skel"
        style={{ width: 208, height: 208, borderRadius: "50%", margin: "0 auto" }}
      />
      <div className="skel" style={{ width: 220, height: 32, margin: "24px auto 0" }} />
      <div className="skel" style={{ width: 140, height: 16, margin: "14px auto 0" }} />
    </div>
  );
}

export function CardLoading() {
  return (
    <div aria-hidden="true">
      <div className="skel" style={{ height: 132 }} />
    </div>
  );
}
