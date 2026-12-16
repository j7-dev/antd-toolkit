import type { TBunnyVideo, TFileInQueue } from '@/refine/bunny/types'

/**
 * Bunny Stream 影片狀態碼
 * @see https://docs.bunny.net/reference/video_getvideo
 */
export const BUNNY_VIDEO_STATUS = {
	CREATED: 0,
	UPLOADED: 1,
	PROCESSING: 2,
	TRANSCODING: 3,
	FINISHED: 4,
	ERROR: 5,
	UPLOAD_FAILED: 6,
} as const

const FAILED_STATUSES: number[] = [
	BUNNY_VIDEO_STATUS.ERROR,
	BUNNY_VIDEO_STATUS.UPLOAD_FAILED,
]

/**
 * 用 Bunny 影片列表同步佇列中「編碼中」檔案的狀態
 * - 編碼完成（encodeProgress 100 或 status FINISHED）：從佇列移除
 * - Bunny 回報失敗（status ERROR / UPLOAD_FAILED）：標成 exception，不再顯示「編碼中」
 * - 其他：更新編碼進度
 * 還在上傳或已失敗的檔案不受影響
 *
 * @param filesInQueue 目前佇列
 * @param videos Bunny 影片列表
 * @returns next 新佇列；hasCompleted 是否有檔案編碼完成（需要 invalidate 影片列表）
 */
export const syncEncodeStatus = (
	filesInQueue: TFileInQueue[],
	videos: TBunnyVideo[],
): { next: TFileInQueue[]; hasCompleted: boolean } => {
	let hasCompleted = false
	const next: TFileInQueue[] = []

	filesInQueue.forEach((fileInQueue) => {
		const video = videos.find(({ guid }) => guid === fileInQueue.videoId)
		if (
			!video ||
			!fileInQueue.isEncoding ||
			fileInQueue.status === 'exception'
		) {
			next.push(fileInQueue)
			return
		}

		if (
			video.encodeProgress === 100 ||
			video.status === BUNNY_VIDEO_STATUS.FINISHED
		) {
			hasCompleted = true
			return
		}

		if (FAILED_STATUSES.includes(video.status)) {
			const lastMessage = (video.transcodingMessages || [])
				.map(({ message }) => message)
				.filter(Boolean)
				.pop()
			next.push({
				...fileInQueue,
				status: 'exception',
				encodeProgress: video.encodeProgress,
				errorMessage: lastMessage || `Bunny video status ${video.status}`,
			})
			return
		}

		next.push({ ...fileInQueue, encodeProgress: video.encodeProgress })
	})

	return { next, hasCompleted }
}
