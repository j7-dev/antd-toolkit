import { describe, it, expect } from 'vitest'
import type { RcFile } from 'antd/lib/upload/interface'
import type { TBunnyVideo, TFileInQueue } from '@/refine/bunny/types'
import { syncEncodeStatus } from './utils'

const makeFileInQueue = (
	override: Partial<TFileInQueue> = {},
): TFileInQueue => ({
	key: 'rc-upload-1',
	file: { name: 'lesson-01.mp4', size: 1024 } as RcFile,
	status: 'active',
	videoId: 'video-guid',
	isEncoding: true,
	encodeProgress: 0,
	uploadProgress: 100,
	...override,
})

const makeVideo = (override: Partial<TBunnyVideo> = {}) =>
	({
		guid: 'video-guid',
		status: 3,
		encodeProgress: 40,
		transcodingMessages: [],
		...override,
	}) as TBunnyVideo

describe('syncEncodeStatus', () => {
	it('更新編碼進度', () => {
		const { next, hasCompleted } = syncEncodeStatus(
			[makeFileInQueue()],
			[makeVideo({ encodeProgress: 40 })],
		)
		expect(next[0].encodeProgress).toBe(40)
		expect(hasCompleted).toBe(false)
	})

	it('編碼完成（100% 或 status 4）從佇列移除', () => {
		const { next, hasCompleted } = syncEncodeStatus(
			[
				makeFileInQueue({ key: 'a', videoId: 'a' }),
				makeFileInQueue({ key: 'b', videoId: 'b' }),
			],
			[
				makeVideo({ guid: 'a', encodeProgress: 100, status: 4 }),
				makeVideo({ guid: 'b', encodeProgress: 99, status: 4 }),
			],
		)
		expect(next).toHaveLength(0)
		expect(hasCompleted).toBe(true)
	})

	it.each([5, 6])(
		'Bunny 回報編碼／上傳失敗（status %i）要標成 exception，不能永遠顯示編碼中',
		(status) => {
			const { next } = syncEncodeStatus(
				[makeFileInQueue()],
				[
					makeVideo({
						status,
						encodeProgress: 35,
						transcodingMessages: [
							{
								timeStamp: '',
								level: 2,
								issueCode: 0,
								message: 'Invalid file',
								value: '',
							},
						],
					}),
				],
			)
			expect(next[0]).toMatchObject({
				status: 'exception',
				encodeProgress: 35,
				errorMessage: 'Invalid file',
			})
		},
	)

	it('已失敗或還在上傳的項目不受影響', () => {
		const failed = makeFileInQueue({ status: 'exception', isEncoding: false })
		const uploading = makeFileInQueue({
			key: 'b',
			videoId: 'b',
			isEncoding: false,
		})
		const { next } = syncEncodeStatus(
			[failed, uploading],
			[makeVideo({ encodeProgress: 100, status: 4 }), makeVideo({ guid: 'b' })],
		)
		expect(next).toEqual([failed, uploading])
	})
})
