const demo = {
  clear() {},
  async run(action, token) {
    const headers = {"X-Demo":"1"};
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(action ? "/try/" + action : "/session", {method:"POST",headers});
    if (response.status === 401) { reset(); return null; }
    const data = await response.json();
    if (!response.ok) throw Error(data.detail || "Try again later.");
    return data;
  }
};
