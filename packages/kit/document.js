// Generated from ../packages/kit/document.jsx with npm run build:jsx.
import { message } from './messages.js';
import { ScrollView } from '@lowtolerance/taf';
export { createScrollReader as createReader } from '@lowtolerance/taf';
export function DocumentView({ locale, accessibleLabel = message(locale, 'kit.document'), ...props }) {
    return ScrollView({ ...props, accessibleLabel,
        followingLabel: message(locale, 'kit.following'), matchLabel: message(locale, 'kit.match') });
}
