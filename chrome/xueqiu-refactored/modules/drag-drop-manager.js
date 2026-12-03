/**
 * 数据列表拖拽排序管理模块。
 * 使用浏览器原生拖拽；表单控件和操作按钮不会触发排序。
 */

export class DragDropManager {
    constructor(options) {
        this.selector = options.selector;
        this.onReorder = options.onReorder;
        this.dragState = {
            draggedElement: null,
            draggedIndex: -1,
            isDragging: false
        };
    }

    init(container = document) {
        const rows = container.querySelectorAll(this.selector);
        rows.forEach(row => {
            row.draggable = true;
            row.addEventListener('dragstart', event => this.handleDragStart(event));
            row.addEventListener('dragend', () => this.handleDragEnd());
            row.addEventListener('dragover', event => this.handleDragOver(event));
            row.addEventListener('drop', event => this.handleDrop(event));
        });
    }

    isInteractiveTarget(target) {
        return Boolean(target?.closest?.('button, input, select, textarea, a, [contenteditable="true"]'));
    }

    handleDragStart(event) {
        if (this.isInteractiveTarget(event.target)) {
            event.preventDefault();
            return;
        }

        const row = event.currentTarget;
        const index = Number.parseInt(row.dataset.index, 10);
        if (!Number.isInteger(index)) {
            event.preventDefault();
            return;
        }

        this.dragState = {
            draggedElement: row,
            draggedIndex: index,
            isDragging: true
        };
        row.classList.add('dragging');

        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(index));
        }
    }

    handleDragOver(event) {
        if (!this.dragState.isDragging) return;

        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

        const targetRow = event.currentTarget;
        if (targetRow === this.dragState.draggedElement) return;

        document.querySelectorAll('.drag-over, .drag-over-bottom').forEach(element => {
            element.classList.remove('drag-over', 'drag-over-bottom');
        });

        const rect = targetRow.getBoundingClientRect();
        const insertBefore = event.clientY < rect.top + rect.height / 2;
        targetRow.classList.add(insertBefore ? 'drag-over' : 'drag-over-bottom');
    }

    handleDrop(event) {
        if (!this.dragState.isDragging) return;

        event.preventDefault();
        const targetRow = event.currentTarget;
        const fromIndex = this.dragState.draggedIndex;

        if (targetRow === this.dragState.draggedElement) {
            this.cleanupDragState();
            return;
        }

        const targetIndex = Number.parseInt(targetRow.dataset.index, 10);
        if (!Number.isInteger(targetIndex)) {
            this.cleanupDragState();
            return;
        }

        const rect = targetRow.getBoundingClientRect();
        const insertBefore = event.clientY < rect.top + rect.height / 2;
        let newIndex = insertBefore ? targetIndex : targetIndex + 1;
        if (fromIndex < newIndex) newIndex--;

        this.cleanupDragState();
        if (newIndex !== fromIndex) this.onReorder?.(fromIndex, newIndex);
    }

    handleDragEnd() {
        this.cleanupDragState();
    }

    cleanupDragState() {
        document.querySelectorAll('.dragging, .drag-over, .drag-over-bottom').forEach(element => {
            element.classList.remove('dragging', 'drag-over', 'drag-over-bottom');
        });
        this.dragState = {
            draggedElement: null,
            draggedIndex: -1,
            isDragging: false
        };
    }
}
