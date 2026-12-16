import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { File as NodeFile, Blob as NodeBlob } from 'node:buffer';
import {
  FormData as NodeFormData,
  Request as NodeRequest,
  Response as NodeResponse,
  fetch as nodeFetch,
} from 'undici';

// Vitest 4's JSDOM bridge reads Blob._buffer, which JSDOM 31 replaced.
// Use the same standards-compliant HTTP/File implementations for multipart tests.
Object.assign(globalThis, {
  File: NodeFile,
  Blob: NodeBlob,
  FormData: NodeFormData,
  Request: NodeRequest,
  Response: NodeResponse,
  fetch: nodeFetch,
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollTo = () => {};
const computedStyle = window.getComputedStyle.bind(window);
window.getComputedStyle = (element) => computedStyle(element);
