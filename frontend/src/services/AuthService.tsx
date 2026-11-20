import { authFetch } from "./authFetch";
import { BACKEND_URL } from "../config/config";

export type LoginInput = {
  username: string;
  password: string;
};

export type SignupInput = LoginInput & {
  sharedQuote: string;
};

export async function SignupService({
  username,
  password,
  sharedQuote,
}: SignupInput) {
  const data = {
    username,
    password,
    sharedQuote,
  };

  const res = await authFetch(BACKEND_URL + "/signup", {
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    method: "POST",
  });

  const message = await res.json();

  if (!res.ok) {
    throw new Error(message.message || "Signup failed");
  }

  return message;
}

export async function LoginService({ username, password }: LoginInput) {
  const data = {
    username,
    password,
  };

  const res = await authFetch(BACKEND_URL + "/signin", {
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    method: "POST",
  });

  const result = await res.json();

  if (!res.ok) {
    throw new Error(result.message || "Login failed");
  }

  // Return the full result - let the component handle success/error
  return result;
}

export async function UserFetchService(token: string) {

  const result = await authFetch(BACKEND_URL + "/user", {
    headers: {
      authorization: token,
    },
    method: "GET",
  });

  const data = await result.json();

  return data;
}

export async function SharedUserService(userId: string) {
  const result = await authFetch(BACKEND_URL + "/brain/user/" + userId, {
    method: "GET",
  });

  const data = await result.json();
  return data.user;
}
