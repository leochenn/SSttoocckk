/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DragDropManager } from '../modules/drag-drop-manager.js';

function createDragEvent(type, dataTransfer, clientY = 0) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
    Object.defineProperty(event, 'clientY', { value: clientY });
    return event;
}

describe('DragDropManager', () => {
    let onReorder;
    let manager;
    let rows;
    let dataTransfer;

    beforeEach(() => {
        document.body.innerHTML = `
            <table><tbody>
                <tr class="watchlist-row" data-index="0"><td class="drag-cell">第一项</td><td><input></td></tr>
                <tr class="watchlist-row" data-index="1"><td>第二项</td></tr>
            </tbody></table>
        `;
        rows = [...document.querySelectorAll('.watchlist-row')];
        rows.forEach(row => {
            row.getBoundingClientRect = () => ({ top: 0, height: 20 });
        });
        dataTransfer = {
            effectAllowed: '',
            dropEffect: '',
            setData: vi.fn()
        };
        onReorder = vi.fn();
        manager = new DragDropManager({ selector: '.watchlist-row', onReorder });
        manager.init();
    });

    it('reorders rows after a native drag and drop', () => {
        expect(rows.every(row => row.draggable)).toBe(true);

        rows[0].querySelector('.drag-cell').dispatchEvent(createDragEvent('dragstart', dataTransfer));
        rows[1].dispatchEvent(createDragEvent('dragover', dataTransfer, 15));
        rows[1].dispatchEvent(createDragEvent('drop', dataTransfer, 15));

        expect(onReorder).toHaveBeenCalledWith(0, 1);
        expect(rows[0].classList.contains('dragging')).toBe(false);
    });

    it('does not start sorting from an interactive control', () => {
        const event = createDragEvent('dragstart', dataTransfer);
        rows[0].querySelector('input').dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(manager.dragState.isDragging).toBe(false);
        expect(onReorder).not.toHaveBeenCalled();
    });
});
