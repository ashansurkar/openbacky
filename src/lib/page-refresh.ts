import {createContext} from 'svelte';
import type {Writable} from 'svelte/store';

export const [getPageRefresh,setPageRefresh]=createContext<Writable<(()=>Promise<void>)|null>>();
