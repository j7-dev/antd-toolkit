import { Upload, isSupported as isTusSupported } from 'tus-js-client'
import type { DetailedError } from 'tus-js-client'

/**
 * Bunny Stream TUS 斷點續傳
 * 大檔用單一 PUT 一次送完時，中途任何網路中斷都會讓 Bunny 把影片標成「上傳失敗」（status 6、0 B），
 * 只能整支重傳；TUS 分段上傳，每段失敗會自動重試，並從 Bunny 已收到的位置續傳。
 * @see https://docs.bunny.net/stream/tus-resumable-uploads
 */
export const BUNNY_TUS_ENDPOINT = 'https://video.bunnycdn.com/tusupload'

/** 編碼解析度，與原本 PUT 的 enabledResolutions 相同 */
export const BUNNY_ENABLED_RESOLUTIONS = '720p,1080p'

/**
 * 每段 50 MiB：單一請求時間短、失敗只要重傳這一段，也低於常見代理的 100MB 請求上限
 */
export const BUNNY_TUS_CHUNK_SIZE = 50 * 1024 * 1024

/** Bunny 官方範例的自動重試間隔（毫秒），用完才算失敗 */
export const BUNNY_TUS_RETRY_DELAYS = [0, 3000, 5000, 10000, 20000, 60000, 60000]

/**
 * 超過這段時間沒有任何進度或請求活動，就視為連線卡住
 * 中斷目前請求並重新 start，tus 會先 HEAD 問 Bunny 收到多少再續傳
 */
export const BUNNY_TUS_STALL_TIMEOUT_MS = 60 * 1000

/** 連續卡住（期間完全沒有新進度）超過這個次數就放棄，顯示失敗讓使用者重試 */
export const BUNNY_TUS_MAX_STALLS = 3

/** 簽章有效期（秒）；Bunny 建議至少 1 小時，未完成的上傳在有效期內可以續傳 */
export const BUNNY_TUS_SIGNATURE_TTL_SECONDS = 24 * 60 * 60

/**
 * 瀏覽器能不能用 TUS 上傳
 * 簽章需要 crypto.subtle，只在安全環境（HTTPS 或 localhost）存在；不能用時改走單次 PUT
 * @returns boolean
 */
export const canUseBunnyTus = (): boolean =>
	isTusSupported && typeof globalThis.crypto?.subtle?.digest === 'function'

/**
 * 產生 Bunny TUS 簽章：SHA256(library_id + api_key + expiration_time + video_id) 的 hex
 * @param params 簽章參數
 * @returns Promise<string>
 */
export const createBunnyTusSignature = async ({
	libraryId,
	apiKey,
	expire,
	videoId,
}: {
	libraryId: string
	apiKey: string
	expire: number
	videoId: string
}): Promise<string> => {
	const digest = await globalThis.crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(`${libraryId}${apiKey}${expire}${videoId}`),
	)
	return Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('')
}

const getResponseStatus = (error: DetailedError): number =>
	error?.originalResponse?.getStatus?.() ?? 0

/**
 * tus 要不要自動重試
 * 網路中斷與 5xx 會重試；4xx（簽章錯誤、過期）重試也不會好，直接失敗，409 / 423 是暫時衝突要重試
 * 不檢查 navigator.onLine：短暫斷線時也要等重試間隔，讓網路有機會恢復
 * @param error tus DetailedError
 * @returns boolean
 */
export const shouldRetryBunnyTusError = (error: DetailedError): boolean => {
	const status = getResponseStatus(error)
	return !(status >= 400 && status < 500 && status !== 409 && status !== 423)
}

/**
 * 把 tus 錯誤轉成可以顯示給使用者的簡短訊息
 * @param error unknown
 * @returns string
 */
export const getBunnyTusErrorMessage = (error: unknown): string => {
	const tusError = error as Partial<DetailedError> | undefined
	if (tusError?.originalRequest) {
		const status = getResponseStatus(tusError as DetailedError)
		if (!status) return 'Network Error'
		const body = (tusError.originalResponse?.getBody?.() || '')
			.trim()
			.slice(0, 200)
		return [`HTTP ${status}`, body].filter(Boolean).join(' ')
	}
	return (error as Error)?.message || 'Unknown error'
}

export type TBunnyTusUploader = {
	/**
	 * 開始上傳；Bunny 確認收到最後一段時 resolve，自動重試用完仍失敗時 reject
	 * 失敗後再呼叫一次會沿用同一個 tus 上傳，從 Bunny 已收到的位置續傳
	 */
	start: () => Promise<void>
	/** 中止上傳 */
	abort: () => void
}

/**
 * 建立上傳到「已建立的 Bunny 影片」的 TUS 上傳器
 * @param params 上傳參數
 * @returns TBunnyTusUploader
 */
export const createBunnyTusUploader = ({
	file,
	libraryId,
	apiKey,
	videoId,
	onProgress,
}: {
	file: File
	libraryId: string
	apiKey: string
	videoId: string
	onProgress: (bytesSent: number, bytesTotal: number) => void
}): TBunnyTusUploader => {
	let upload: Upload | null = null
	let settle: {
		resolve: () => void
		reject: (error: Error) => void
	} | null = null
	let stallTimer: ReturnType<typeof setTimeout> | undefined
	let consecutiveStalls = 0

	const disarmStallTimer = () => clearTimeout(stallTimer)

	const finish = (error?: Error) => {
		disarmStallTimer()
		const current = settle
		settle = null
		if (!current) return
		if (error) {
			current.reject(error)
		} else {
			current.resolve()
		}
	}

	const handleStall = () => {
		if (!upload || !settle) return
		consecutiveStalls += 1
		const stalledUpload = upload
		if (consecutiveStalls > BUNNY_TUS_MAX_STALLS) {
			void stalledUpload.abort()
			finish(
				new Error(
					`Upload stalled: no progress for ${BUNNY_TUS_STALL_TIMEOUT_MS / 1000} seconds`,
				),
			)
			return
		}
		// 中斷卡住的請求後重新 start，tus 會用已取得的上傳網址續傳
		void stalledUpload.abort().then(() => {
			if (!settle) return
			armStallTimer()
			stalledUpload.start()
		})
	}

	// 有任何請求活動或進度就重新計時
	function armStallTimer() {
		disarmStallTimer()
		stallTimer = setTimeout(handleStall, BUNNY_TUS_STALL_TIMEOUT_MS)
	}

	const createUpload = async (): Promise<Upload> => {
		const expire =
			Math.floor(Date.now() / 1000) + BUNNY_TUS_SIGNATURE_TTL_SECONDS
		const signature = await createBunnyTusSignature({
			libraryId,
			apiKey,
			expire,
			videoId,
		})

		return new Upload(file, {
			endpoint: BUNNY_TUS_ENDPOINT,
			chunkSize: BUNNY_TUS_CHUNK_SIZE,
			retryDelays: BUNNY_TUS_RETRY_DELAYS,
			// 每次都會建立新的 Bunny 影片，舊的上傳網址屬於別支影片，不能拿來續傳
			storeFingerprintForResuming: false,
			headers: {
				AuthorizationSignature: signature,
				AuthorizationExpire: String(expire),
				VideoId: videoId,
				LibraryId: String(libraryId),
				EnabledResolutions: BUNNY_ENABLED_RESOLUTIONS,
			},
			metadata: {
				filetype: file.type || 'video/*',
				title: file.name,
			},
			onBeforeRequest: () => {
				armStallTimer()
			},
			onProgress: (bytesSent, bytesTotal) => {
				consecutiveStalls = 0
				armStallTimer()
				onProgress(bytesSent, bytesTotal)
			},
			onShouldRetry: (error) => {
				const shouldRetry = shouldRetryBunnyTusError(error)
				// 等待自動重試間隔時不算卡住，下一個請求送出時（onBeforeRequest）再重新計時
				if (shouldRetry) disarmStallTimer()
				return shouldRetry
			},
			onSuccess: () => {
				finish()
			},
			onError: (error) => {
				finish(new Error(getBunnyTusErrorMessage(error)))
			},
		})
	}

	const start = () =>
		new Promise<void>((resolve, reject) => {
			settle = { resolve, reject }
			consecutiveStalls = 0
			const run = async () => {
				upload ??= await createUpload()
				if (!settle) return
				armStallTimer()
				upload.start()
			}
			run().catch((error) => finish(error as Error))
		})

	const abort = () => {
		void upload?.abort()
		finish(new Error('Upload aborted'))
	}

	return { start, abort }
}
