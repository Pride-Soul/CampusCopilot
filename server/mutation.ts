/** mutation 引擎已移到 shared/，服务端和前端预览共用同一份实现 */
export { applyMutation, applyAction, periodKey } from '../shared/mutation';
