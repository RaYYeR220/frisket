/** The page ground: soft radial pools and a grain layer, fixed to the viewport. Render once per page. */
export function Ground() {
  return (
    <>
      <div className="pools" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
    </>
  );
}
