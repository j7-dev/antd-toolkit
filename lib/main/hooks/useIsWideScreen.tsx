import { useSyncExternalStore } from 'react'

/** 與 tailwind.config.js 的 xl 相同，媒體庫從這個寬度起才有空間並排顯示詳情 */
const WIDE_QUERY = '(min-width: 1280px)'

const subscribe = (onChange: () => void) => {
	const query = window.matchMedia(WIDE_QUERY)
	query.addEventListener('change', onChange)
	return () => query.removeEventListener('change', onChange)
}

/** 視窗寬度是否達到 xl（1280px） */
export const useIsWideScreen = () =>
	useSyncExternalStore(
		subscribe,
		() => window.matchMedia(WIDE_QUERY).matches,
		() => true,
	)
