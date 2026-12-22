'use client';

import { useRef, useState } from 'react';
import type { DragEvent } from 'react';

export interface FileDrop {
  /** A file is being dragged over the area. */
  dragging: boolean;
  handlers: {
    onDragEnter: (event: DragEvent) => void;
    onDragOver: (event: DragEvent) => void;
    onDragLeave: (event: DragEvent) => void;
    onDrop: (event: DragEvent) => void;
  };
}

function hasFiles(event: DragEvent): boolean {
  return [...event.dataTransfer.types].includes('Files');
}

/**
 * Makes an area take a dropped file. Spread `handlers` on the area. Text or
 * a link dragged over it is left alone, so it still drops into a field.
 * Children fire their own enter and leave events, so a counter, not a flag,
 * says when the drag has left the whole area.
 */
export function useFileDrop(
  onFile: (file: File) => void,
  disabled = false,
): FileDrop {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  return {
    dragging: dragging && !disabled,
    handlers: {
      onDragEnter: (event) => {
        if (disabled || !hasFiles(event)) return;
        event.preventDefault();
        depth.current += 1;
        setDragging(true);
      },
      onDragOver: (event) => {
        if (disabled || !hasFiles(event)) return;
        // Without this the browser opens the file in place of the page.
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave: (event) => {
        if (disabled || !hasFiles(event)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      },
      onDrop: (event) => {
        if (disabled || !hasFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        const [file] = event.dataTransfer.files;
        if (file) onFile(file);
      },
    },
  };
}
