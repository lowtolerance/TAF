// Generated from components/cell-grid.jsx with npm run build:jsx.
import { jsx as _jsx } from "@lowtolerance/taf/jsx-runtime";
// A single focus stop for a whole board. Layout and drawing belong to the
// caller. Both input paths activate the same zero-based logical cell.
export function CellGrid({ frame, col, row, cellWidth = 1, cellHeight = 1, onMove, onActivate, onWheel, ...props }) {
    const width = frame.cols / cellWidth, height = frame.rows / cellHeight;
    if (![cellWidth, cellHeight, width, height].every(n => Number.isInteger(n) && n > 0))
        throw RangeError('Expected a frame of whole cells');
    if (!Number.isInteger(col) || !Number.isInteger(row) ||
        col < 0 || col >= width || row < 0 || row >= height)
        throw RangeError('Cursor outside grid');
    function navigate(event) {
        switch (event.key.name) {
            case 'left':
                col = Math.max(0, col - 1);
                break;
            case 'right':
                col = Math.min(width - 1, col + 1);
                break;
            case 'up':
                row = Math.max(0, row - 1);
                break;
            case 'down':
                row = Math.min(height - 1, row + 1);
                break;
            case 'enter':
                event.preventDefault();
                return onActivate(col, row);
            default: return;
        }
        event.preventDefault();
        return onMove(col, row);
    }
    function point(event) {
        if (event.action === 'wheel' && onWheel)
            return onWheel(event.deltaRows);
        if (event.action !== 'click')
            return false;
        return onActivate(Math.floor(event.col / cellWidth), Math.floor(event.row / cellHeight));
    }
    return _jsx("surface", { ...props, frame: frame, focusable: true, onKey: navigate, onPointer: point });
}
