import { createHash } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 攔截 tus-js-client：記錄建構參數，讓測試自己觸發 onProgress / onSuccess / onError
type TFakeOptions = Record<string, any>
type TFakeUpload = {
	file: unknown
	options: TFakeOptions
	start: ReturnType<typeof vi.fn>
	abort: ReturnType<typeof vi.fn>
}
const { fakeUploads, FakeUpload } = vi.hoisted(() => {
	const fakeUploads: TFakeUpload[] = []
	class FakeUpload {
		file: unknown
		options: TFakeOptions
		start = vi.fn()
		abort = vi.fn(() => Promise.resolve())
		constructor(file: unknown, options: TFakeOptions) {
			this.file = file
			this.options = options
			fakeUploads.push(this as unknown as TFakeUpload)
		}
	}
	return { fakeUploads, FakeUpload }
})
vi.mock('tus-js-client', () => ({
	Upload: FakeUpload,
	isSupported: true,
}))

import {
	BUNNY_TUS_ENDPOINT,
	BUNNY_TUS_CHUNK_SIZE,
	BUNNY_TUS_RETRY_DELAYS,
	BUNNY_TUS_STALL_TIMEOUT_MS,
	BUNNY_TUS_MAX_STALLS,
	canUseBunnyTus,
	createBunnyTusSignature,
	createBunnyTusUploader,
	shouldRetryBunnyTusError,
	getBunnyTusErrorMessage,
} from './bunnyTus'

const LIBRARY_ID = '123456'
const API_KEY = 'stream-api-key'
const VIDEO_ID = 'video-guid'

const makeFile = () =>
	new File(['x'.repeat(100)], 'lesson-12-part2.mp4', { type: 'video/mp4' })

// 模擬 tus 的 DetailedError
const makeTusError = (status?: number, body = '') =>
	Object.assign(new Error('tus: unexpected response'), {
		originalRequest: { getMethod: () => 'PATCH' },
		originalResponse:
			status === undefined
				? null
				: { getStatus: () => status, getBody: () => body },
	})

// 讓排在後面的 promise 跑完
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

// 等 createBunnyTusUploader 內部的 async 簽章（crypto.subtle）算完、tus Upload 建好並 start
const waitForUpload = async (count = 1) => {
	await vi.waitFor(() => {
		expect(fakeUploads).toHaveLength(count)
		expect(fakeUploads[count - 1].start).toHaveBeenCalled()
	})
	return fakeUploads[count - 1]
}

describe('createBunnyTusSignature', () => {
	it('等於 SHA256(library_id + api_key + expiration_time + video_id) 的 hex（Bunny 官方規格）', async () => {
		const expected = createHash('sha256')
			.update(`${LIBRARY_ID}${API_KEY}1700000000${VIDEO_ID}`)
			.digest('hex')
		await expect(
			createBunnyTusSignature({
				libraryId: LIBRARY_ID,
				apiKey: API_KEY,
				expire: 1700000000,
				videoId: VIDEO_ID,
			}),
		).resolves.toBe(expected)
	})
})

describe('canUseBunnyTus', () => {
	it('瀏覽器有 crypto.subtle（HTTPS 後台）時可用 TUS', () => {
		expect(canUseBunnyTus()).toBe(true)
	})

	it('沒有 crypto.subtle（例如非 HTTPS 的後台）時不能用 TUS', () => {
		vi.stubGlobal('crypto', {})
		expect(canUseBunnyTus()).toBe(false)
		vi.unstubAllGlobals()
	})
})

describe('shouldRetryBunnyTusError', () => {
	it.each([
		[undefined, true], // 網路中斷、沒有回應
		[500, true],
		[502, true],
		[409, true], // 暫時衝突
		[423, true],
		[401, false], // 簽章錯誤，重試也沒用
		[400, false], // 過期
		[404, false],
	])('HTTP %s → 重試 %s', (status, expected) => {
		expect(shouldRetryBunnyTusError(makeTusError(status) as any)).toBe(expected)
	})
})

describe('getBunnyTusErrorMessage', () => {
	it('有回應時顯示 HTTP 狀態碼與回應內容', () => {
		expect(getBunnyTusErrorMessage(makeTusError(401, 'Unauthorized'))).toBe(
			'HTTP 401 Unauthorized',
		)
	})

	it('沒有回應（網路中斷）時顯示 Network Error', () => {
		expect(getBunnyTusErrorMessage(makeTusError())).toBe('Network Error')
	})

	it('不是 tus 請求錯誤時顯示原本訊息', () => {
		expect(getBunnyTusErrorMessage(new Error('Upload stalled'))).toBe(
			'Upload stalled',
		)
	})
})

describe('createBunnyTusUploader', () => {
	beforeEach(() => {
		fakeUploads.length = 0
		vi.useRealTimers()
	})
	afterEach(() => {
		vi.useRealTimers()
	})

	const setup = () => {
		const onProgress = vi.fn()
		const uploader = createBunnyTusUploader({
			file: makeFile(),
			libraryId: LIBRARY_ID,
			apiKey: API_KEY,
			videoId: VIDEO_ID,
			onProgress,
		})
		return { uploader, onProgress }
	}

	it('用 Bunny TUS 端點分段上傳到剛建立的影片，並帶簽章與 720p/1080p 編碼設定', async () => {
		const { uploader } = setup()
		void uploader.start()
		await waitForUpload()

		expect(fakeUploads).toHaveLength(1)
		const { options } = fakeUploads[0]
		expect(options.endpoint).toBe(BUNNY_TUS_ENDPOINT)
		expect(options.chunkSize).toBe(BUNNY_TUS_CHUNK_SIZE)
		expect(options.retryDelays).toEqual(BUNNY_TUS_RETRY_DELAYS)
		// 每次都建立新的 Bunny 影片，不能拿 localStorage 裡舊影片的上傳網址續傳
		expect(options.storeFingerprintForResuming).toBe(false)
		expect(options.metadata).toEqual({
			filetype: 'video/mp4',
			title: 'lesson-12-part2.mp4',
		})

		const { headers } = options
		expect(headers.VideoId).toBe(VIDEO_ID)
		expect(headers.LibraryId).toBe(LIBRARY_ID)
		expect(headers.EnabledResolutions).toBe('720p,1080p')
		const expire = Number(headers.AuthorizationExpire)
		expect(expire).toBeGreaterThan(Date.now() / 1000 + 3600)
		expect(headers.AuthorizationSignature).toBe(
			createHash('sha256')
				.update(`${LIBRARY_ID}${API_KEY}${expire}${VIDEO_ID}`)
				.digest('hex'),
		)
		expect(fakeUploads[0].start).toHaveBeenCalledTimes(1)
	})

	it('Bunny 確認收到最後一段（onSuccess）才算上傳完成', async () => {
		const { uploader, onProgress } = setup()
		let done = false
		const started = uploader.start().then(() => {
			done = true
		})
		await waitForUpload()

		const { options } = fakeUploads[0]
		options.onProgress(100, 100)
		expect(onProgress).toHaveBeenCalledWith(100, 100)
		await flush()
		// 位元組送完但 Bunny 還沒回應，不能算完成
		expect(done).toBe(false)

		options.onSuccess({ lastResponse: {} })
		await started
		expect(done).toBe(true)
	})

	it('自動重試用完仍失敗時 reject，訊息帶 HTTP 狀態碼', async () => {
		const { uploader } = setup()
		const started = uploader.start()
		await waitForUpload()

		fakeUploads[0].options.onError(makeTusError(401, 'Unauthorized'))
		await expect(started).rejects.toThrow('HTTP 401 Unauthorized')
	})

	it('失敗後再按 start（重試）要沿用同一個 tus 上傳續傳，不重新建立', async () => {
		const { uploader } = setup()
		const first = uploader.start()
		await waitForUpload()
		fakeUploads[0].options.onError(makeTusError())
		await expect(first).rejects.toThrow('Network Error')

		const second = uploader.start()
		await flush()
		expect(fakeUploads).toHaveLength(1)
		expect(fakeUploads[0].start).toHaveBeenCalledTimes(2)

		fakeUploads[0].options.onSuccess({ lastResponse: {} })
		await expect(second).resolves.toBeUndefined()
	})

	it('連線卡住（一段時間沒有任何進度或回應）要中斷並從 Bunny 已收到的位置續傳', async () => {
		vi.useFakeTimers()
		const { uploader } = setup()
		void uploader.start()
		const upload = await waitForUpload()
		expect(upload.start).toHaveBeenCalledTimes(1)

		// 有進度就不算卡住
		await vi.advanceTimersByTimeAsync(BUNNY_TUS_STALL_TIMEOUT_MS - 1000)
		upload.options.onProgress(50, 100)
		await vi.advanceTimersByTimeAsync(BUNNY_TUS_STALL_TIMEOUT_MS - 1000)
		expect(upload.abort).not.toHaveBeenCalled()

		// 超過時間沒有任何動靜 → abort 後重新 start（tus 會先 HEAD 問 Bunny 收到多少再續傳）
		await vi.advanceTimersByTimeAsync(1000)
		expect(upload.abort).toHaveBeenCalledTimes(1)
		expect(upload.start).toHaveBeenCalledTimes(2)
	})

	it('tus 在等待自動重試的期間不算卡住', async () => {
		vi.useFakeTimers()
		const { uploader } = setup()
		void uploader.start()
		const upload = await waitForUpload()

		// tus 決定要重試 → 等 retryDelays（最長 60 秒）期間不能被判定卡住
		expect(upload.options.onShouldRetry(makeTusError(502), 0, {})).toBe(true)
		await vi.advanceTimersByTimeAsync(BUNNY_TUS_STALL_TIMEOUT_MS * 2)
		expect(upload.abort).not.toHaveBeenCalled()

		// 下一個請求送出後重新開始計時
		upload.options.onBeforeRequest({})
		await vi.advanceTimersByTimeAsync(BUNNY_TUS_STALL_TIMEOUT_MS)
		expect(upload.abort).toHaveBeenCalledTimes(1)
	})

	it('連續卡住且完全沒有進度時放棄並 reject，讓使用者看到失敗可以重試', async () => {
		vi.useFakeTimers()
		const { uploader } = setup()
		const started = uploader.start()
		const assertion = expect(started).rejects.toThrow(/stalled/i)
		const upload = await waitForUpload()

		await vi.advanceTimersByTimeAsync(
			BUNNY_TUS_STALL_TIMEOUT_MS * (BUNNY_TUS_MAX_STALLS + 1),
		)
		await assertion
		// 最後一次只 abort、不再自動 start
		expect(upload.abort).toHaveBeenCalledTimes(BUNNY_TUS_MAX_STALLS + 1)
		expect(upload.start).toHaveBeenCalledTimes(BUNNY_TUS_MAX_STALLS + 1)
	})
})
