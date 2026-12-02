
import helmet from 'helmet';

export function createSecurityMiddleware(
  enableHsts = false
) {
  return helmet({

    contentSecurityPolicy: {
      useDefaults: false,

      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'none'"],
        objectSrc: ["'none'"]
      }
    },

    frameguard: {
      action: 'deny'
    },

    strictTransportSecurity: enableHsts
      ? {
          maxAge: 31536000,
          includeSubDomains: false,
          preload: false
        }
      : false,

    referrerPolicy: {
      policy: 'no-referrer'
    },

    crossOriginResourcePolicy: {
      policy: 'same-origin'
    },

    crossOriginOpenerPolicy: {
      policy: 'same-origin'
    },

    crossOriginEmbedderPolicy: false,

    hidePoweredBy: true

  });
}
