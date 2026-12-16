import { useState } from 'react'
import { UploadFile, UploadProps } from 'antd'
import { RcFile } from 'antd/lib/upload/interface'
import { useAtom } from 'jotai'
import { AxiosProgressEvent } from 'axios'
import { getVideoUrl } from '@/main/utils'
import {
	useBunny,
	TUploadStatus,
	TBunnyVideo,
	TUploadVideoResponse,
	TFileInQueue,
	filesInQueueAtom,
} from '@/refine/bunny'
import {
	BUNNY_ENABLED_RESOLUTIONS,
	canUseBunnyTus,
	createBunnyTusUploader,
	TBunnyTusUploader,
} from './bunnyTus'

/**
 * 位元組送完、但 Bunny 還沒回應成功前停在這個百分比
 * 避免「顯示 100% 卻還沒完成」
 */
const MAX_PROGRESS_BEFORE_RESPONSE = 99

/**
 * 把上傳錯誤轉成可以顯示給使用者的訊息
 * 有 HTTP 回應時帶狀態碼與 Bunny 回應訊息（例如 401 API Key 錯誤），否則是網路錯誤訊息
 * @param error unknown
 * @returns string
 */
const getUploadErrorMessage = (error: unknown): string => {
	const { response, message } = (error ?? {}) as {
		response?: { status?: number; data?: { message?: string } | string }
		message?: string
	}
	if (response?.status) {
		const data = response.data
		const detail = typeof data === 'string' ? data : data?.message
		return [`HTTP ${response.status}`, detail].filter(Boolean).join(' ')
	}
	return message || 'Unknown error'
}

/**
 * 用於處理媒體上傳的 Hook
 * @see https://ant.design/components/upload-cn#api
 * 在 beforeUpload 返回 false 时，会返回 File 对象。在下个大版本我们会统一返回 { originFileObj: File } 对象。当前版本已经兼容所有场景下 info.file.originFileObj 获取原 File 写法。你可以提前切换。
 * @param uploadProps UploadProps - 上傳配置參數
 * @returns 返回上傳所需的配置和狀態
 */
export const useMediaUpload = (uploadProps?: UploadProps) => {
	const { bunny_library_id, bunny_stream_api_key, bunny_stream_axios } =
		useBunny()
	const [, setFilesInQueue] = useAtom(filesInQueueAtom)

	// 這個是想做多檔同時上傳，但目前應該是比較不會用到
	const [fileList, setFileList] = useState<
		(UploadFile & {
			videoId?: string
		})[]
	>([])

	const mergedUploadProps: UploadProps = {
		customRequest: async (options) => {
			const file = options?.file as RcFile
			const preview = getVideoUrl(file) // 用瀏覽器轉換為預覽的 URL

			// 更新佇列中這個檔案的狀態
			const updateFileInQueue = (patch: Partial<TFileInQueue>) => {
				setFilesInQueue((prev) =>
					prev.map((fileInQueue) =>
						fileInQueue?.key === file?.uid
							? { ...fileInQueue, ...patch }
							: fileInQueue,
					),
				)
			}

			// 添加到佇列
			setFilesInQueue((prev) => [
				...prev,
				{
					key: file?.uid,
					file: file as RcFile,
					status: 'active' as TUploadStatus,
					videoId: '',
					isEncoding: false,
					encodeProgress: 0,
					uploadProgress: 0,
					preview,
				},
			])

			// 上傳進度用實際送出的位元組計算；Bunny 確認完成前最多 99%
			let lastPercent = 0
			const reportProgress = (loaded: number, total?: number) => {
				const size = total || file?.size
				if (!size) return
				const percent = Math.min(
					MAX_PROGRESS_BEFORE_RESPONSE,
					Math.floor((loaded / size) * 100),
				)
				if (percent === lastPercent) return
				lastPercent = percent
				updateFileInQueue({ uploadProgress: percent })
			}

			// TUS 上傳器建立後保留，重試時從 Bunny 已收到的位置續傳
			let videoId = ''
			let tusUploader: TBunnyTusUploader | null = null
			let isRunning = false

			// 建立影片 → 上傳；失敗時顯示原因並提供重試
			const run = async (): Promise<void> => {
				if (isRunning) return
				isRunning = true
				updateFileInQueue({
					status: 'active' as TUploadStatus,
					errorMessage: undefined,
					retry: undefined,
				})

				try {
					if (!videoId) {
						// 創建影片 API
						const createVideoResult =
							await bunny_stream_axios.post<TBunnyVideo>(
								`/${bunny_library_id}/videos`,
								{
									title: (file as RcFile)?.name || 'unknown name',
								},
							)
						videoId = createVideoResult?.data?.guid || ''
						if (!videoId) {
							throw new Error('Bunny did not return a video ID')
						}

						// 把 vid 更新到全局佇列狀態
						lastPercent = 0
						updateFileInQueue({ videoId, uploadProgress: 0 })
					}

					if (canUseBunnyTus()) {
						// TUS 分段上傳：每段失敗自動重試、續傳，Bunny 確認收到最後一段才算完成
						tusUploader ??= createBunnyTusUploader({
							file,
							libraryId: bunny_library_id,
							apiKey: bunny_stream_api_key,
							videoId,
							onProgress: reportProgress,
						})
						await tusUploader.start()
					} else {
						// 備援：沒有 crypto.subtle（非 HTTPS 後台）無法產生 TUS 簽章，改用單次 PUT
						await putVideo(videoId)
					}

					// 設定為 100% 並進入 Bunny 編碼階段
					updateFileInQueue({ uploadProgress: 100, isEncoding: true })
				} catch (error) {
					// 單次 PUT 失敗時 Bunny 可能已把影片標成上傳失敗（status 6），重試時建立新影片
					if (!tusUploader) videoId = ''

					// 顯示失敗（網路中斷、API Key 錯誤、Bunny 回 4xx / 5xx、連線卡住）並提供重試
					updateFileInQueue({
						status: 'exception' as TUploadStatus,
						errorMessage: getUploadErrorMessage(error),
						retry: () => {
							void run()
						},
					})
				} finally {
					isRunning = false
				}
			}

			// 單次 PUT 上傳整支檔案（備援）
			const putVideo = async (vId: string) => {
				const uploadVideo = await bunny_stream_axios.put<TUploadVideoResponse>(
					`/${bunny_library_id}/videos/${vId}?enabledResolutions=${encodeURIComponent(BUNNY_ENABLED_RESOLUTIONS)}`,
					file,
					{
						headers: {
							'Content-Type': 'video/*',
						},
						onUploadProgress: ({ loaded, total }: AxiosProgressEvent) =>
							reportProgress(loaded, total),
					},
				)

				if (!uploadVideo?.data?.success) {
					throw new Error(
						uploadVideo?.data?.message ||
							`HTTP ${uploadVideo?.data?.statusCode ?? ''}`.trim(),
					)
				}
			}

			await run()
		},
		onRemove: (file) => {
			setFileList(fileList.filter((fileItem) => fileItem.uid !== file.uid))
		},
		listType: 'text',
		itemRender: () => <></>,
		fileList,
		accept: 'video/*',
		multiple: true, // 是否支持多選文件，ie10+ 支持。按住 ctrl 多選文件
		// maxCount: 1, // 最大檔案數
		...uploadProps,
	}

	return { uploadProps: mergedUploadProps, fileList, setFileList }
}
