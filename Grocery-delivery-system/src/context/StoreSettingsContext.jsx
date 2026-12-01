import { createContext, useContext, useEffect, useState } from 'react'
import { getApiErrorMessage, settings as settingsApi } from '../services/api.js'
import { useToast } from './ToastContext.jsx'

const StoreSettingsContext = createContext(null)

export function StoreSettingsProvider({ children }) {
  const toast = useToast()
  const [settings, setSettings] = useState(null)

  useEffect(() => {
    let active = true

    settingsApi.getPublic()
      .then(({ data }) => {
        if (active) setSettings(data.settings)
      })
      .catch((error) => {
        if (active) {
          toast.error(getApiErrorMessage(error, 'Store settings could not be loaded.'))
        }
      })

    const updateSettings = (event) => {
      if (event.detail?.settings) setSettings(event.detail.settings)
    }
    const updateStoreStatus = (event) => {
      if (typeof event.detail?.isOpen !== 'boolean') return
      setSettings((current) => current
        ? { ...current, isStoreOpen: event.detail.isOpen }
        : current)
    }

    window.addEventListener('grocery-store-settings-change', updateSettings)
    window.addEventListener('grocery-store-status-change', updateStoreStatus)

    return () => {
      active = false
      window.removeEventListener('grocery-store-settings-change', updateSettings)
      window.removeEventListener('grocery-store-status-change', updateStoreStatus)
    }
  }, [toast])

  return (
    <StoreSettingsContext.Provider value={settings}>
      {children}
    </StoreSettingsContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStoreSettings() {
  return useContext(StoreSettingsContext)
}
