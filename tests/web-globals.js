// Jest 27's Node environment predates the Web APIs used by Next.js handlers.
import {
  Headers,
  ReadableStream,
  Request,
  Response,
} from 'next/dist/compiled/@edge-runtime/primitives';

Object.assign(global, { Headers, ReadableStream, Request, Response });
