import { useCallback, useEffect, useRef, useState } from "react";

/**
 * CopyState - Map of keys whose text was successfully copied. A key is present (true) only
 * while the "copied" indicator should show; failed copies never add a key.
 */
type CopyState = { [key: string | number]: true };

/**
 * Copies text using the legacy `document.execCommand("copy")` path.
 * Works where the async Clipboard API is blocked: cross-origin iframes whose parent
 * did not delegate `clipboard-write`, and non-secure (http) contexts.
 * @param {string} text - Text to copy.
 * @returns {boolean} true if the browser reported a successful copy.
 */
// ponytail: execCommand is deprecated but still supported everywhere; drop once all embeds delegate clipboard-write.
const legacyCopy = (text: string): boolean => {
	const previouslyFocused = document.activeElement as HTMLElement | null;
	const textarea = document.createElement("textarea");
	textarea.value = text;
	textarea.setAttribute("readonly", "");
	// Off-screen, not display:none — hidden elements can't be selected
	textarea.style.position = "fixed";
	textarea.style.top = "-9999px";
	textarea.style.opacity = "0";
	document.body.appendChild(textarea);
	try {
		textarea.select();
		return document.execCommand?.("copy") ?? false;
	} catch (error) {
		console.error("[useClipboard] execCommand copy failed:", error);
		return false;
	} finally {
		textarea.remove();
		previouslyFocused?.focus?.();
	}
};

/**
 * Writes text to the clipboard: async Clipboard API first, legacy execCommand fallback.
 * @param {string} text - Text to copy.
 * @returns {Promise<boolean>} true if either method succeeded.
 */
const writeToClipboard = async (text: string): Promise<boolean> => {
	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch (error) {
		// Typically NotAllowedError inside an iframe without allow="clipboard-write"
		console.warn(
			"[useClipboard] Clipboard API failed, using fallback:",
			error
		);
	}
	return legacyCopy(text);
};

/**
 * useClipboard - A hook to copy text to the clipboard. It manages a separate state for each text.
 * Uses the async Clipboard API, falling back to `execCommand("copy")` when blocked (e.g. iframe embeds).
 * @param {number} delay - The delay in milliseconds after which the state for a text is reset. Default is 2500 ms.
 * @returns {Function} copy - A function that takes a string and copies it to the clipboard.
 * @returns {object} state - Map of key (or the text itself, if no key given) → true, present only after a successful copy and until `delay` elapses. Failed copies leave no entry.
 * @example
 * const { copy, state } = useClipboard();
 * copy("Text to copy", "textid1");
 * if (state["textid1"]) {
 *  alert("Copied to clipboard!");
 * }
 */
const useClipboard = ({ delay = 2500 } = {}) => {
	const [state, setState] = useState<CopyState>({});
	// Latest attempt id + reset timer per key, so out-of-order results can't clobber newer ones
	const attemptRef = useRef<Record<string | number, number>>({});
	const timerRef = useRef<
		Record<string | number, ReturnType<typeof setTimeout>>
	>({});

	useEffect(() => {
		const timers = timerRef.current;
		return () => Object.values(timers).forEach(clearTimeout);
	}, []);

	/**
	 * A function to copy text to the clipboard and manage its state.
	 * @param {string} valueToCopy - The text to copy to the clipboard.
	 * @param {string | number} [key] - An optional key to identify the copied text in the state. If not provided, the text itself will be used as the key.
	 * @param {Function} [onCopy] - An optional callback function to execute after the text is successfully copied.
	 * @returns {void}
	 */
	const copy = useCallback(
		(valueToCopy: string, key?: string | number, onCopy?: () => void) => {
			if (!valueToCopy) {
				return;
			}

			const _key: string | number = key ?? valueToCopy;
			const attempt = (attemptRef.current[_key] ?? 0) + 1;
			attemptRef.current[_key] = attempt;
			clearTimeout(timerRef.current[_key]);

			writeToClipboard(valueToCopy).then((copied) => {
				if (attemptRef.current[_key] !== attempt) {
					return; // A newer copy for this key superseded this one
				}

				const removeKey = () =>
					setState((prev) => {
						const { [_key]: _, ...rest } = prev;
						return rest;
					});

				if (!copied) {
					console.error("[useClipboard] Copy failed for key:", _key);
					removeKey(); // Clear any stale success indicator
					return;
				}

				setState((prev) => ({ ...prev, [_key]: true as const }));
				timerRef.current[_key] = setTimeout(removeKey, delay);
				onCopy?.();
			});
		},
		[delay]
	);

	return { copy, state };
};

export default useClipboard;
