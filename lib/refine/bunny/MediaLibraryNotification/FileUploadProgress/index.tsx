import { FC, memo } from 'react'
import { Button, Progress, Tooltip } from 'antd'
import { TFileInQueue } from '@/refine/bunny/types'
import { CodeOutlined, ReloadOutlined } from '@ant-design/icons'
import { MdFileUpload } from 'react-icons/md'
import { useLocale } from '@/main/components/LocaleProvider'

const FileUploadProgress: FC<{
	fileInQueue: TFileInQueue
}> = ({ fileInQueue }) => {
	const t = useLocale('BunnyModule')
	const {
		status,
		uploadProgress,
		isEncoding,
		encodeProgress,
		file,
		errorMessage,
		retry,
	} = fileInQueue
	const { name } = file
	const isFailed = status === 'exception'
	const stageLabel = isEncoding ? t.encoding : t.uploading
	const failedLabel = isEncoding ? t.encodeFailed : t.uploadFailed
	const failedText = [failedLabel, errorMessage].filter(Boolean).join('：')

	return (
		<div className="at-grid at-grid-cols-2 at-place-content-center at-mb-2">
			<Tooltip
				title={isFailed ? failedText : stageLabel}
				zIndex={10000}
				className="at-flex at-items-center at-gap-2"
			>
				{isEncoding ? (
					<CodeOutlined className="at-size-3.5" />
				) : (
					<MdFileUpload className="at-size-3.5" />
				)}
				<p className="at-flex-1 at-m-0 at-text-xs at-truncate">{name}</p>
			</Tooltip>

			<Progress
				size="small"
				percent={isEncoding ? encodeProgress : uploadProgress}
				// status 本身就是 antd Progress 的狀態值（active / normal / exception / success）
				status={status || 'active'}
			/>

			{isFailed && (
				<div className="at-col-span-2 at-flex at-items-center at-gap-2">
					<p className="at-flex-1 at-m-0 at-text-xs at-text-red-500">
						{failedText}
					</p>
					{/* 只有上傳失敗才能重試；TUS 會從 Bunny 已收到的位置續傳 */}
					{retry && (
						<Button
							size="small"
							type="link"
							icon={<ReloadOutlined />}
							onClick={retry}
						>
							{t.retry}
						</Button>
					)}
				</div>
			)}
		</div>
	)
}

export default memo(FileUploadProgress)
