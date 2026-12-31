import { FC, ReactNode, useId, useState } from 'react'
import { DownOutlined, UpOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { zh_TW } from '@/main/locales/zh_TW'

/**
 * 媒體庫窄畫面用的詳情面板
 *
 * 貼在捲動範圍底部，預設只有一列（檔名 + 查看詳情），展開後才顯示完整內容並自己捲動。
 * 不推擠清單，也不用遮罩，選取後可以接著選下一個。
 * 用 sticky 而非抽屜：媒體庫也會放在 SimpleModal 裡，sticky 會跟著彈窗的捲動範圍走，
 * 不必處理層級。
 */
export const MediaDetailPanel: FC<{
	title: ReactNode
	children: ReactNode
	viewText?: string
	hideText?: string
}> = ({
	title,
	children,
	viewText = zh_TW.WpMediaLibrary.viewDetail,
	hideText = zh_TW.WpMediaLibrary.hideDetail,
}) => {
	const [isOpen, setIsOpen] = useState(false)
	const contentId = useId()

	return (
		<div className="at-sticky at-bottom-0 at-z-50 at-mt-4 at-rounded-t-lg at-border at-border-solid at-border-gray-200 at-bg-white at-shadow-lg">
			<div className="at-flex at-items-center at-justify-between at-gap-2 at-px-4 at-py-2">
				<span className="at-min-w-0 at-truncate at-text-sm">{title}</span>
				<Button
					type="link"
					className="at-shrink-0"
					icon={isOpen ? <DownOutlined /> : <UpOutlined />}
					iconPosition="end"
					aria-expanded={isOpen}
					aria-controls={contentId}
					onClick={() => setIsOpen((prev) => !prev)}
				>
					{isOpen ? hideText : viewText}
				</Button>
			</div>
			{isOpen && (
				<div
					id={contentId}
					className="at-max-h-[55vh] at-overflow-y-auto at-border-0 at-border-t at-border-solid at-border-gray-200 at-p-4"
				>
					{/* 與寬螢幕的詳情欄同寬，平板上預覽圖才不會佔滿整個面板 */}
					<div className="at-mx-auto at-max-w-[28rem]">{children}</div>
				</div>
			)}
		</div>
	)
}
