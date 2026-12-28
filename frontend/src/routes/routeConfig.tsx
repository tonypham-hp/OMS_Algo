/* eslint-disable react-refresh/only-export-components -- file cấu hình route, không phải module component */
import { lazy, type ComponentType } from 'react'
import type { RouteObject } from 'react-router-dom'
import { AppLayout } from '@/components/AppLayout'
import { LazyLoader } from './LazyLoader'
import { LoginRoute } from './LoginRoute'
import { PermissionRoute } from './PermissionRoute'
import { ProtectedRoute } from './ProtectedRoute'

const Login = lazy(() => import('@/pages/Login'))
const OrderCenter = lazy(() => import('@/pages/OrderCenter'))
const PlaceOrder = lazy(() => import('@/pages/PlaceOrder'))
const StrategyTemplates = lazy(() => import('@/pages/StrategyTemplates'))
const OrderBook = lazy(() => import('@/pages/OrderBook'))
const OrderDetail = lazy(() => import('@/pages/OrderDetail'))
const ExecutionReport = lazy(() => import('@/pages/ExecutionReport'))
const History = lazy(() => import('@/pages/History'))
const Operations = lazy(() => import('@/pages/Operations'))
const StrategyConfig = lazy(() => import('@/pages/StrategyConfig'))
const RulePacks = lazy(() => import('@/pages/RulePacks'))
const Glossary = lazy(() => import('@/pages/Glossary'))
const Settings = lazy(() => import('@/pages/Settings'))
const Workspace = lazy(() => import('@/pages/Workspace'))
const PriceBoard = lazy(() => import('@/pages/PriceBoard'))
const Alerts = lazy(() => import('@/pages/Alerts'))
const Positions = lazy(() => import('@/pages/Positions'))
const Baskets = lazy(() => import('@/pages/Baskets'))
const AlgoMonitor = lazy(() => import('@/pages/AlgoMonitor'))
const Forbidden = lazy(() => import('@/pages/Forbidden'))
const NotFound = lazy(() => import('@/pages/NotFound'))

const page = (Page: ComponentType) => (
  <LazyLoader>
    <Page />
  </LazyLoader>
)

export const routes: RouteObject[] = [
  {
    // "/" khi chưa đăng nhập là trang giới thiệu, gộp chung với đăng nhập.
    element: <LoginRoute />,
    children: [
      { path: '/', element: page(Login) },
      { path: '/login', element: page(Login) },
    ],
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: '/trung-tam', element: page(OrderCenter) },
          { path: '/bao-cao/hieu-qua', element: page(ExecutionReport) },
          { path: '/bao-cao/lich-su', element: page(History) },
          { path: '/thuat-ngu', element: page(Glossary) },
          // Cài đặt giao diện: mọi vai trò.
          { path: '/cai-dat', element: page(Settings) },
          {
            element: <PermissionRoute permission="place_order" />,
            children: [
              { path: '/dat-lenh', element: page(PlaceOrder) },
              // Bàn làm việc (Đợt 10A): mọi vai trò đặt được lệnh; khách hàng mặc định bố cục Cơ bản.
              { path: '/ban-lam-viec', element: page(Workspace) },
              // Bảng giá (Đợt 11A): bảng giá chứng khoán đầy đủ cột; bấm giá để điền phiếu lệnh.
              { path: '/bang-gia', element: page(PriceBoard) },
              { path: '/mau-chien-luoc', element: page(StrategyTemplates) },
              { path: '/canh-bao', element: page(Alerts) },
              { path: '/vi-the', element: page(Positions) },
              // Rổ lệnh (Đợt 12.6): gửi nhiều lệnh cùng lúc, theo dõi và hủy cả rổ.
              { path: '/ro-lenh', element: page(Baskets) },
            ],
          },
          {
            element: <PermissionRoute permission="order_book" />,
            children: [
              { path: '/so-lenh', element: page(OrderBook) },
              { path: '/so-lenh/:id', element: page(OrderDetail) },
              // Giám sát lệnh thuật toán (Đợt 14): blotter cha-con, tiến độ so với lịch, hàng đợi ngoại lệ, sửa hàng loạt.
              { path: '/giam-sat-thuat-toan', element: page(AlgoMonitor) },
            ],
          },
          {
            element: <PermissionRoute permission="operations" />,
            children: [{ path: '/van-hanh', element: page(Operations) }],
          },
          {
            element: <PermissionRoute permission="strategy_config" />,
            children: [{ path: '/cau-hinh', element: page(StrategyConfig) }],
          },
          {
            element: <PermissionRoute permission="rule_config" />,
            children: [{ path: '/cau-hinh/luat', element: page(RulePacks) }],
          },
          { path: '/403', element: page(Forbidden) },
          { path: '*', element: page(NotFound) },
        ],
      },
    ],
  },
]
