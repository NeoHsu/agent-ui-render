export type CdpResult = {
	result?: { result?: { value?: unknown }; data?: string };
	exceptionDetails?: unknown;
	error?: { message: string };
};

export type CdpTarget = {
	type: string;
	url?: string;
	webSocketDebuggerUrl: string;
};

type Pending = {
	resolve: (value: CdpResult) => void;
	reject: (error: Error) => void;
};

type CdpMessage = CdpResult & {
	id?: number;
	method?: string;
	params?: {
		request?: { url?: unknown };
		entry?: { level?: unknown; text?: unknown };
	};
};

export type CdpSession = {
	send: (
		method: string,
		params?: Record<string, unknown>,
	) => Promise<CdpResult>;
	evaluate: <T>(expression: string) => Promise<T>;
	waitForCondition: (expression: string, attempts?: number) => Promise<boolean>;
	captureScreenshot: () => Promise<Uint8Array>;
	externalRequests: string[];
	contentSecurityPolicyErrors: string[];
	close: () => void;
};

export function assert(
	condition: unknown,
	message: string,
): asserts condition {
	if (!condition) throw new Error(message);
}

export async function wait(milliseconds: number): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function targetsForPort(port: number): Promise<CdpTarget[]> {
	const response = await fetch(`http://127.0.0.1:${port}/json`);
	if (!response.ok) {
		throw new Error(`Unable to discover Chrome targets: HTTP ${response.status}`);
	}
	return (await response.json()) as CdpTarget[];
}

async function openSocket(target: CdpTarget): Promise<WebSocket> {
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise<void>((resolve, reject) => {
		socket.addEventListener("open", () => resolve(), { once: true });
		socket.addEventListener(
			"error",
			() => reject(new Error("CDP WebSocket failed")),
			{ once: true },
		);
	});
	return socket;
}

function parseMessage(data: unknown): CdpMessage | null {
	try {
		return JSON.parse(String(data)) as CdpMessage;
	} catch {
		return null;
	}
}

function trackMessages(
	socket: WebSocket,
	pending: Map<number, Pending>,
	externalRequests: string[],
	contentSecurityPolicyErrors: string[],
): void {
	socket.addEventListener("message", (event) => {
		const message = parseMessage(event.data);
		if (!message) return;
		if (message.method === "Network.requestWillBeSent") {
			const url = message.params?.request?.url;
			if (typeof url === "string" && /^https?:/i.test(url)) {
				externalRequests.push(url);
			}
		}
		if (message.method === "Log.entryAdded") {
			const entry = message.params?.entry;
			if (
				entry?.level === "error" &&
				typeof entry.text === "string" &&
				/Content Security Policy|Refused to/i.test(entry.text)
			) {
				contentSecurityPolicyErrors.push(entry.text);
			}
		}
		if (!message.id) return;
		const callback = pending.get(message.id);
		if (!callback) return;
		pending.delete(message.id);
		if (message.error) callback.reject(new Error(message.error.message));
		else callback.resolve(message);
	});
}

export async function connectCdp(
	port: number,
	acceptTarget: (target: CdpTarget) => boolean,
	defaultConditionAttempts = 100,
): Promise<CdpSession> {
	const targets = await targetsForPort(port);
	const target = targets.find(acceptTarget);
	if (!target) throw new Error("Chrome page target not found");

	const socket = await openSocket(target);
	let nextId = 1;
	const pending = new Map<number, Pending>();
	const externalRequests: string[] = [];
	const contentSecurityPolicyErrors: string[] = [];
	trackMessages(socket, pending, externalRequests, contentSecurityPolicyErrors);

	function send(
		method: string,
		params: Record<string, unknown> = {},
	): Promise<CdpResult> {
		const id = nextId++;
		socket.send(JSON.stringify({ id, method, params }));
		return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
	}

	async function evaluate<T>(expression: string): Promise<T> {
		const response = await send("Runtime.evaluate", {
			expression,
			returnByValue: true,
			awaitPromise: true,
		});
		if (response.exceptionDetails) {
			throw new Error(
				`Browser evaluation failed: ${JSON.stringify(response.exceptionDetails)}`,
			);
		}
		return response.result?.result?.value as T;
	}

	async function waitForCondition(
		expression: string,
		attempts = defaultConditionAttempts,
	): Promise<boolean> {
		if (attempts <= 0) return false;
		if (await evaluate<boolean>(expression)) return true;
		await wait(50);
		return waitForCondition(expression, attempts - 1);
	}

	async function captureScreenshot(): Promise<Uint8Array> {
		const response = await send("Page.captureScreenshot", {
			format: "png",
			fromSurface: true,
			captureBeyondViewport: false,
		});
		const data = response.result?.data;
		assert(data, "Chrome did not return screenshot data");
		return Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
	}

	return {
		send,
		evaluate,
		waitForCondition,
		captureScreenshot,
		externalRequests,
		contentSecurityPolicyErrors,
		close: () => socket.close(),
	};
}
