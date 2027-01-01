/** Un seul glisser pour toutes les bordures de l'application (D04). */
export function startDrag(axis: 'x' | 'y', from: { clientX: number; clientY: number }, onMove: (delta: number) => void, onEnd: () => void): void {
  const at = (e: { clientX: number; clientY: number }) => (axis === 'x' ? e.clientX : e.clientY);
  const origin = at(from);
  const move = (e: MouseEvent) => onMove(at(e) - origin);
  const end = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', end);
    window.removeEventListener('blur', end);
    onEnd();
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', end);
  // Fenêtre quittée en plein geste : le relâchement n'arriverait jamais.
  window.addEventListener('blur', end);
}
