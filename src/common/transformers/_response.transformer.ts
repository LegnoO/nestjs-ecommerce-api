// // ** Types
// import { ApiResponse } from '../@types/api-response.type';

// export function toApiResponse<T>(data: T): ApiResponse<T> {
//   return {
//     success: true,
//     data,
//     meta: {
//       timestamp: Date.now(),
//     },
//   };
// }

// export function isApiResponse(value: unknown): value is ApiResponse {
//   return typeof value === 'object' && value !== null && 'success' in value;
// }
