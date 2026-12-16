import { act, renderHook } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createStore, Provider as JotaiProvider } from 'jotai'
import type { ReactNode } from 'react'
import type { RcFile } from 'antd/lib/upload/interface'

// '@/refine/bunny' 的 barrel 在測試環境有循環匯入，只提供 useMediaUpload 需要的最小實作
vi.mock('@/refine/bunny', async () => {
	const { atom } = await import('jotai')
	const { createContext, useContext } = await import('react')
	const BunnyContext = createContext<any>(null)
	return {
		BunnyContext,
		useBunny: () => useContext(BunnyContext),
		filesInQueueAtom: atom([]),
	}
})

// TUS 上傳器本身在 bunnyTus.test.ts 測，這裡只驗證 hook 怎麼使用它
type TFakeTusUploader = {
	params: Record<string, any>
	start: ReturnType<typeof vi.fn>
	abort: ReturnType<typeof vi.fn>
	resolve: () => void
	reject: (error: Error) => void
}
const tusMock = vi.hoisted(() => ({
	canUseBunnyTus: vi.fn(() => true),
	createBunnyTusUploader: vi.fn(),
	uploaders: [] as TFakeTusUploader[],
}))
vi.mock('./bunnyTus', () => ({
	BUNNY_ENABLED_RESOLUTIONS: '720p,1080p',
	canUseBunnyTus: tusMock.canUseBunnyTus,
	createBunnyTusUploader: tusMock.createBunnyTusUploader,
}))

import { BunnyContext, filesInQueueAtom } from '@/refine/bunny'
import { useMediaUpload } from './useMediaUpload'

const LIBRARY_ID = '123456'
const VIDEO_ID = 'video-guid'

const mockAxios = {
	post: vi.fn(),
	put: vi.fn(),
}

const makeFile = () => {
	const file = new File(['x'.repeat(100)], 'lesson-01.mp4', {
		type: 'video/mp4',
	}) as RcFile
	Object.defineProperty(file, 'uid', { value: 'rc-upload-1' })
	return file
}

const makeFakeTusUploader = (params: Record<string, any>) => {
	const uploader = {
		params,
		resolve: () => {},
		reject: () => {},
	} as unknown as TFakeTusUploader
	uploader.start = vi.fn(
		() =>
			new Promise<void>((resolve, reject) => {
				uploader.resolve = resolve
				uploader.reject = reject
			}),
	)
	uploader.abort = vi.fn()
	tusMock.uploaders.push(uploader)
	return uploader
}

const setup = () => {
	const store = createStore()
	const wrapper = ({ children }: { children: ReactNode }) => (
		<JotaiProvider store={store}>
			<BunnyContext.Provider
				value={{
					bunny_library_id: LIBRARY_ID,
					bunny_stream_api_key: 'test-key',
					bunny_cdn_hostname: 'vz-test.b-cdn.net',
					bunny_stream_axios: mockAxios as any,
					bunny_data_provider_result: {},
				}}
			>
				{children}
			</BunnyContext.Provider>
		</JotaiProvider>
	)
	const { result } = renderHook(() => useMediaUpload(), { wrapper })
	const upload = async (file: RcFile) => {
		await act(async () => {
			await result.current.uploadProps.customRequest?.({ file } as any)
		})
	}
	const queue = () => store.get(filesInQueueAtom)
	return { upload, queue }
}

beforeEach(() => {
	vi.clearAllMocks()
	vi.stubGlobal('URL', {
		...URL,
		createObjectURL: vi.fn(() => 'blob:preview'),
	})
	mockAxios.post.mockResolvedValue({ data: { guid: VIDEO_ID } })
	tusMock.uploaders.length = 0
	tusMock.canUseBunnyTus.mockReturnValue(true)
	tusMock.createBunnyTusUploader.mockImplementation(makeFakeTusUploader)
})

describe('useMediaUpload（TUS 分段續傳）', () => {
	it('建立影片後交給 TUS 分段上傳，不再用單次 PUT 傳整支檔案', async () => {
		const { upload, queue } = setup()
		const file = makeFile()
		let uploading: Promise<void> = Promise.resolve()
		await act(async () => {
			uploading = upload(file)
		})

		expect(mockAxios.put).not.toHaveBeenCalled()
		expect(tusMock.createBunnyTusUploader).toHaveBeenCalledTimes(1)
		const [uploader] = tusMock.uploaders
		expect(uploader.params).toMatchObject({
			file,
			libraryId: LIBRARY_ID,
			apiKey: 'test-key',
			videoId: VIDEO_ID,
		})
		expect(uploader.start).toHaveBeenCalledTimes(1)

		await act(async () => {
			uploader.params.onProgress(50, 100)
		})
		expect(queue()[0].uploadProgress).toBe(50)

		// 位元組送完但 Bunny 還沒確認最後一段前，不能顯示 100%
		await act(async () => {
			uploader.params.onProgress(100, 100)
		})
		expect(queue()[0].uploadProgress).toBe(99)

		await act(async () => {
			uploader.resolve()
			await uploading
		})
		expect(queue()[0]).toMatchObject({
			status: 'active',
			uploadProgress: 100,
			isEncoding: true,
			videoId: VIDEO_ID,
		})
	})

	it('TUS 自動重試用完仍失敗：顯示失敗原因並提供重試；重試沿用同一支影片續傳', async () => {
		const { upload, queue } = setup()
		let uploading: Promise<void> = Promise.resolve()
		await act(async () => {
			uploading = upload(makeFile())
		})
		const [uploader] = tusMock.uploaders

		await act(async () => {
			uploader.reject(new Error('Network Error'))
			await uploading
		})
		expect(queue()[0]).toMatchObject({
			status: 'exception',
			isEncoding: false,
			errorMessage: 'Network Error',
		})
		expect(queue()[0].retry).toBeTypeOf('function')

		await act(async () => {
			queue()[0].retry?.()
		})
		// 重試中：回到上傳狀態、清掉錯誤，不能重複按
		expect(queue()[0].status).toBe('active')
		expect(queue()[0].errorMessage).toBeUndefined()
		expect(queue()[0].retry).toBeUndefined()
		// 沒有重新建立 Bunny 影片，也沒有建立新的 TUS 上傳，而是續傳
		expect(mockAxios.post).toHaveBeenCalledTimes(1)
		expect(tusMock.createBunnyTusUploader).toHaveBeenCalledTimes(1)
		expect(uploader.start).toHaveBeenCalledTimes(2)

		await act(async () => {
			uploader.resolve()
		})
		expect(queue()[0]).toMatchObject({ uploadProgress: 100, isEncoding: true })
	})

	it('建立影片就失敗時，重試要重新建立影片', async () => {
		mockAxios.post.mockRejectedValueOnce(new Error('Network Error'))

		const { upload, queue } = setup()
		await upload(makeFile())
		expect(queue()[0].status).toBe('exception')
		expect(tusMock.createBunnyTusUploader).not.toHaveBeenCalled()

		await act(async () => {
			queue()[0].retry?.()
		})
		expect(mockAxios.post).toHaveBeenCalledTimes(2)
		expect(queue()[0].videoId).toBe(VIDEO_ID)
		expect(tusMock.uploaders[0].start).toHaveBeenCalledTimes(1)
	})
})

describe('useMediaUpload（瀏覽器不支援 TUS 簽章時的單次 PUT 備援）', () => {
	beforeEach(() => {
		tusMock.canUseBunnyTus.mockReturnValue(false)
	})

	it('PUT 失敗後重試要建立新影片（失敗的那支在 Bunny 可能已被標成上傳失敗）', async () => {
		mockAxios.post
			.mockResolvedValueOnce({ data: { guid: 'failed-guid' } })
			.mockResolvedValueOnce({ data: { guid: 'new-guid' } })
		mockAxios.put
			.mockRejectedValueOnce(new Error('Network Error'))
			.mockResolvedValueOnce({
				data: { success: true, message: 'OK', statusCode: 200 },
			})

		const { upload, queue } = setup()
		await upload(makeFile())
		expect(queue()[0].status).toBe('exception')
		expect(tusMock.createBunnyTusUploader).not.toHaveBeenCalled()

		await act(async () => {
			queue()[0].retry?.()
		})
		expect(mockAxios.post).toHaveBeenCalledTimes(2)
		expect(mockAxios.put).toHaveBeenLastCalledWith(
			expect.stringContaining('/videos/new-guid?enabledResolutions=720p%2C1080p'),
			expect.anything(),
			expect.anything(),
		)
		expect(queue()[0]).toMatchObject({
			videoId: 'new-guid',
			uploadProgress: 100,
			isEncoding: true,
		})
	})

	it('上傳進度要來自瀏覽器實際送出的位元組（onUploadProgress），不是估算', async () => {
		let reportProgress: ((e: { loaded: number; total?: number }) => void) | undefined
		let resolvePut: (value: unknown) => void = () => {}
		mockAxios.put.mockImplementation((_url, _file, config) => {
			reportProgress = config?.onUploadProgress
			return new Promise((resolve) => {
				resolvePut = resolve
			})
		})

		const { upload, queue } = setup()
		const file = makeFile()
		let uploading: Promise<void> = Promise.resolve()
		await act(async () => {
			uploading = upload(file)
		})

		expect(reportProgress).toBeTypeOf('function')
		await act(async () => {
			reportProgress?.({ loaded: 50, total: 100 })
		})
		expect(queue()[0].uploadProgress).toBe(50)

		// 位元組送完但 Bunny 還沒回應前，不能顯示 100%
		await act(async () => {
			reportProgress?.({ loaded: 100, total: 100 })
		})
		expect(queue()[0].uploadProgress).toBe(99)

		await act(async () => {
			resolvePut({ data: { success: true, message: 'OK', statusCode: 200 } })
			await uploading
		})
		expect(queue()[0]).toMatchObject({
			uploadProgress: 100,
			isEncoding: true,
			videoId: VIDEO_ID,
		})
	})

	it('上傳請求失敗（網路中斷）要標成 exception 並保留錯誤訊息', async () => {
		mockAxios.put.mockRejectedValue(new Error('Network Error'))

		const { upload, queue } = setup()
		await upload(makeFile())

		expect(queue()[0]).toMatchObject({
			status: 'exception',
			isEncoding: false,
			errorMessage: 'Network Error',
		})
	})

	it('建立影片失敗（例如 API Key 錯誤 401）要標成 exception 並帶 HTTP 狀態碼', async () => {
		mockAxios.post.mockRejectedValue(
			Object.assign(new Error('Request failed with status code 401'), {
				isAxiosError: true,
				response: { status: 401, data: { message: 'Unauthorized' } },
			}),
		)

		const { upload, queue } = setup()
		await upload(makeFile())

		expect(mockAxios.put).not.toHaveBeenCalled()
		expect(queue()[0].status).toBe('exception')
		expect(queue()[0].errorMessage).toContain('401')
		expect(queue()[0].errorMessage).toContain('Unauthorized')
	})

	it('Bunny 回 success: false 時要標成 exception 並帶回應訊息', async () => {
		mockAxios.put.mockResolvedValue({
			data: { success: false, message: 'Video upload failed', statusCode: 400 },
		})

		const { upload, queue } = setup()
		await upload(makeFile())

		expect(queue()[0]).toMatchObject({
			status: 'exception',
			errorMessage: 'Video upload failed',
		})
	})
})
