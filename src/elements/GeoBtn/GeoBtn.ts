import GeoBtnTemplate from './GeoBtn.html?raw'

/** Button that gets the user's location, from the browser or from the iOS app wrapper. */
export default class GeoBtn extends HTMLElement {
  /** Options for the browser's geolocation request. */
  private options: PositionOptions = { enableHighAccuracy: true }
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.handleClick = this.handleClick.bind(this)
    this.handleSuccess = this.handleSuccess.bind(this)
    this.handleError = this.handleError.bind(this)
  }

  /**
   * Renders the button the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = GeoBtnTemplate
    const btn = this.querySelector('[js-geo-btn]') as HTMLButtonElement
    btn.addEventListener('click', this.handleClick)
  }

  getPosition() {
    return new Promise((resolve: PositionCallback, reject: PositionErrorCallback) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, this.options)
    })
  }

  handleError: PositionErrorCallback = (err) => {
    console.warn(`ERROR(${err.code}): ${err.message}`)
    if (err.code === GeolocationPositionError.PERMISSION_DENIED) {
      window.Arbolado.alert('danger', 'El acceso a tu ubicación está desactivado. Activalo en la configuración de tu navegador o buscá la dirección.')
    } else if (err.code === GeolocationPositionError.POSITION_UNAVAILABLE) {
      window.Arbolado.alert('danger', 'Tu dispositivo no pudo determinar tu ubicación. Revisá que la ubicación esté activada e intentá de nuevo, o buscá la dirección.')
    } else if (err.code === GeolocationPositionError.TIMEOUT) {
      window.Arbolado.alert('danger', 'Encontrar tu ubicación tardó demasiado. Intentá de nuevo en un lugar con mejor señal, o buscá la dirección.')
    } else {
      window.Arbolado.alert('danger', 'No se pudo determinar tu ubicación. Intentá de nuevo o buscá la dirección.')
    }
    window.Arbolado.emitEvent(this, 'arbolado:geo/error', { error: err })
  }

  handleSuccess = ({ coords }: { coords: GeolocationCoordinates }) => {
    window.Arbolado.emitEvent(this, 'arbolado:geo/success', { lat: coords.latitude, lng: coords.longitude })
  }

  handleClick() {
    window.Arbolado.emitEvent(this, 'arbolado:geo/searching')
    if (window.ios) { // If we're running inside the iOS app wrapper:
      // Subscribe to the event that will return the user's location or an error from the iOS app
      document.addEventListener('arbolado:ios/location', (event) => {
        const { detail } = event
        if (detail.error) {
          // Error === 1 means the user has just denied us access to their location. No error message needed.
          if (detail.error === '2') {
            // Error === 2 => means the app has no location access permissions.
            window.Arbolado.alert('danger', 'El acceso a tu ubicación está desactivado. Activalo en Configuración → Apps → Arbolado Urbano → Ubicación, o buscá la dirección.')
          } else if (detail.error === '3') {
            // Error === 3 => Unknown error.
            window.Arbolado.alert('danger', 'No se pudo determinar tu ubicación. Intentá de nuevo o buscá la dirección.')
          }
          window.Arbolado.emitEvent(this, 'arbolado:geo/error', { error: detail.error })
        } else {
          this.handleSuccess(detail)
        }
      }, { once: true })
      // Call the provided method to get the user's location
      window.ios.getCurrentPosition()
    } else {
      // If we're not inside the iOS app call the browser's native method to get the user's location
      this.getPosition().then(this.handleSuccess).catch(this.handleError)
    }
  }
}