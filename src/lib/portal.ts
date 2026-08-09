// Svelte action that moves a node to be a direct child of <body> (or
// another target) once mounted, and removes it again on destroy.
//
// Needed because Shell.svelte's `.track` (src/components/shell/Shell.svelte)
// carries an inline `transform: translateX(...)` for the swipe/pane
// mechanic — per the CSS spec, ANY ancestor with a `transform` becomes the
// containing block for `position: fixed` descendants, so a naive `position:
// fixed` overlay rendered from inside a pane (e.g. Compose.svelte's sheet,
// SealAnimation.svelte's overlay) ends up positioned relative to the 5-pane-
// wide, horizontally-shifted track instead of the viewport — visibly
// off-screen for every pane except the first (home). `use:portal` sidesteps
// this by detaching the node from the pane's DOM subtree entirely.
export function portal(node: HTMLElement, target: string | HTMLElement = 'body') {
  const targetEl = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
  targetEl?.appendChild(node);

  return {
    destroy() {
      node.remove();
    },
  };
}
