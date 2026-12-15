import { type LngLatBounds } from "mapbox-gl"

import { type Step } from "../elements/AddTreeForm/AddTreeForm"
import { type Filters } from "./Filters"
import { type Species } from "./Species"
import { type Tree } from "./Tree"

export type ArboladoEventMap = {
  'arbolado:loading': CustomEvent<{ loading: boolean }>
  'arbolado:ios/location': CustomEvent<{ error: '2' | '3', coords?: never } | { error?: never, coords: GeolocationCoordinates }>
  'arbolado:captcha/callback': CustomEvent<{ token: string }>
  'arbolado:captcha/loaded': CustomEvent<void>
  'arbolado:queryParams/update': CustomEvent<void>
  'arbolado:overlay/click': CustomEvent<void>
  'arbolado:tab/open': CustomEvent<void>
  'arbolado:tab/close': CustomEvent<void>
  'arbolado:alert/closed': CustomEvent<void>
  'arbolado:modal/open': CustomEvent<void>
  'arbolado:modal/close': CustomEvent<void>
  'arbolado:geo/searching': CustomEvent<void>
  'arbolado:address/selected': CustomEvent<{ lat: number, lng: number }>
  'arbolado:geo/success': CustomEvent<{ lat: number, lng: number }>
  'arbolado:geo/error': CustomEvent<{ error: GeolocationPositionError | '2' | '3' }>
  'arbolado:form/step': CustomEvent<{ previous: Step, current: Step }>
  'arbolado:species/change': CustomEvent<{ species: Species | null | undefined }>
  'arbolado:species/loaded': CustomEvent<void>
  'arbolado:map/loaded': CustomEvent<void>
  'arbolado:map/move': CustomEvent<{ bounds: LngLatBounds }>
  'arbolado:search': CustomEvent<{ filters: Filters }>
  'arbolado:tree/selected': CustomEvent<{ id: string }>
  'arbolado:tree/displayed': CustomEvent<{ tree: Tree }>
  'arbolado:trees/update': CustomEvent<void>
}