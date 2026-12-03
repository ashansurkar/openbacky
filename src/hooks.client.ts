import type {HandleClientError} from '@sveltejs/kit';
import {captureFrontendError} from './lib/analytics';
import {captureNavigationHistory} from './lib/native-back-navigation';

export const init=()=>captureNavigationHistory();
export const handleError:HandleClientError=({error})=>{captureFrontendError(error,'svelte');};
