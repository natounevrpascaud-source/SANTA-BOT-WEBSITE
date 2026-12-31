function apiAuth(req, res, next) {
  const secret = process.env.API_SECRET;
  const authorization = req.headers.authorization || "";

  if (!secret) {
    return res.status(500).json({
      message: "API_SECRET_NOT_CONFIGURED"
    });
  }

  if (authorization !== `Bearer ${secret}`) {
    return res.status(401).json({
      message: "UNAUTHORIZED"
    });
  }

  next();
}

function adminAuth(req, res, next) {
  if (!req.session || !req.session.admin) {
    return res.status(401).json({
      message: "ADMIN_LOGIN_REQUIRED"
    });
  }

  next();
}

module.exports = { apiAuth, adminAuth };
