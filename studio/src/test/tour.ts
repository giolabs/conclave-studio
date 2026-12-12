/** Marks the tour's welcome as already offered, so it does not cover the app in a test. */
export function skipTourWelcome(): void {
  localStorage.setItem("conclave-studio-tour", JSON.stringify({ offered: true, seen: [] }));
}
