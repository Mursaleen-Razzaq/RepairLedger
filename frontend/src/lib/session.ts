export const AUTH_TOKEN_SESSION_KEY = 'repairledger.accessToken'
export const SELECTED_SHOP_SESSION_KEY = 'repairledger.selectedShopId'

export function clearSelectedShopSession(): void {
  try {
    sessionStorage.removeItem(SELECTED_SHOP_SESSION_KEY)
  } catch {
    // Session state is still cleared in React if browser storage is unavailable.
  }
}
