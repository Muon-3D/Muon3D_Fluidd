// Tests and the layout harness exercise the full English fallback together.
import { merge } from 'lodash-es'
import shared from '../en.yaml'
import first from '../setup-stage/en.yaml'
import nearby from './nearby.yaml'

export default merge({}, shared, first, nearby)
