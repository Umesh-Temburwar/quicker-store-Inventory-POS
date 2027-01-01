import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ENV } from './config/env.js';
import apiRoutes from './routes/index.js';
import { errorHandler } from './middleware/errorHandler.js';
import { sendSuccess } from './utils/apiResponse.js';

const app: Express = express();

// Security Headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

// CORS Configuration (Strict allowlist across Store, Customer, Rider, Super Admin, and Capacitor origins)
const allowedOrigins = [
  ENV.CLIENT_URL,
  process.env.APP_URL,
  process.env.CUSTOMER_APP_URL,
  process.env.RIDER_APP_URL,
  process.env.SUPER_ADMIN_APP_URL,
  ...ENV.CORS_ORIGINS,
  'https://quicker-store.vercel.app',
  'capacitor://localhost',
  'https://localhost',
  ...(ENV.NODE_ENV !== 'production'
    ? [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:5174',
        'http://127.0.0.1:5174',
        'http://localhost:5175',
        'http://127.0.0.1:5175',
        'http://localhost:5176',
      ]
    : []),
].filter(Boolean) as string[];

const ALLOWED_VERCEL_PREVIEW_REGEX = /^https:\/\/quik(er|cker)-[a-z0-9-]+\.vercel\.app$/i;

app.use(
  cors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => {
      // Allow requests with no origin (native mobile apps, server-to-server health checks, curl/Supertest)
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOrigins.includes(origin) || ALLOWED_VERCEL_PREVIEW_REGEX.test(origin)) {
        return callback(null, true);
      }
      if (
        ENV.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+):\d+$/.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
    exposedHeaders: ['X-Subscription-Source', 'X-Workspace-Source'],
  })
);

// Rate Limiting (200 requests per 15 min for general API; strict 20/15min for auth)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many requests from this IP, please try again after 15 minutes',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_AUTH_ATTEMPTS',
      message: 'Too many authentication attempts. Please wait 15 minutes and try again.',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', limiter);
app.use('/api/v1/auth/', authLimiter);

// Request parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Health Check (handles both /health and /api/health)
const healthHandler = (_req: Request, res: Response) => {
  sendSuccess(res, {
    status: 'healthy',
    platform: 'Quiker ERP',
    service: 'quicker-backend',
    active_store: {
      id: 'QUICKER_MAIN',
      name: 'Quiker ERP',
    },
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: ENV.NODE_ENV,
  }, 'Quiker ERP Backend API is operational');
};

app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

// API Routes (v1 primary + /api alias for compatibility)
app.use('/api/v1', apiRoutes);
app.use('/api', apiRoutes);

// 404 Handler for undefined routes
app.use((_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested API route does not exist',
    },
  });
});

// Centralized Error Handling Middleware
app.use(errorHandler);

const PORT = ENV.PORT;
let server: any;
if (ENV.NODE_ENV !== 'test') {
  server = app.listen(PORT, () => {
    console.log(`🚀 Dairy Shop Backend running on port ${PORT} [${ENV.NODE_ENV}]`);
    console.log(`🔗 Health check available at http://localhost:${PORT}/health`);
    console.log(`📦 API v1 mounted at http://localhost:${PORT}/api/v1`);
  });
}

// Graceful Shutdown
const gracefulShutdown = () => {
  console.log('Stopping server gracefully...');
  server.close(() => {
    console.log('HTTP server closed.');
    process.exit(0);
  });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

export default app;

