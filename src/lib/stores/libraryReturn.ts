import { writable } from 'svelte/store';

/** The last library page visited: the settings sidebar's "back to books" leads there */
export const libraryReturn = writable<string>('/');
