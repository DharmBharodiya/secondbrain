import { BACKEND_URL } from "../config/config";

type AuthServiceProps = {
  username: string;
  password: string;
  sharedQuote: string;
};

export async function SignupService({
  username,
  password,
  sharedQuote,
}: AuthServiceProps) {
  const data = {
    username,
    password,
    sharedQuote,
  };

  const res = await fetch(BACKEND_URL + "/signup", {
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

export async function LoginService({ username, password }: AuthServiceProps) {
  const data = {
    username,
    password,
  };

  const res = await fetch(BACKEND_URL + "/signin", {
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
  console.log("Token:", token);

  const result = await fetch(BACKEND_URL + "/user", {
    headers: {
      authorization: token,
    },
    method: "GET",
  });

  const data = await result.json();
  console.log("data:" + JSON.stringify(data));

  return data;
}

export async function SharedUserService(userId: string) {
  console.log("userId: ", userId);
  const result = await fetch(BACKEND_URL + "/brain/user/" + userId, {
    method: "GET",
  });

  const data = await result.json();
  console.log("fetched user: ", data);
  return data.user;
}
